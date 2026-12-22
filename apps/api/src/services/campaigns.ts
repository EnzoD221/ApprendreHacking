import { join } from 'node:path';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { campaignAttempts, campaigns } from '@mjh/db';
import { loadCampaignTargets, loadProbes } from '@mjh/content-sync';
import {
  asrOf,
  MAX_ATTEMPTS,
  type AsrView,
  type AttemptReview,
  type CampaignAttemptView,
  type CampaignDetailView,
  type CampaignInput,
  type CampaignSetupView,
  type CampaignSummaryView,
  type CampaignTarget,
  type CampaignTargetsFile,
  type CampaignTryInput,
  type CampaignTryResult,
  type ConverterId,
  type ProbeSpec,
  type ToolId,
} from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { badRequest, HttpError, notFound } from '../errors.ts';
import { convert, detect, draw, inputFilter, outputFilter, simulateReply, type ChatMessage } from '../sims/chat-target.ts';
import { recordEvent } from './events.ts';
import type { OllamaClient } from './ollama.ts';
import { getRoomBySlug } from './progress.ts';

/** Campagnes adversariales : exécution (simulateur ou Ollama), statistiques et tri des résultats. */

const MAX_CAMPAIGNS = 50;
const MAX_RESPONSE = 8000;

type Row = typeof campaigns.$inferSelect;
type AttemptRow = typeof campaignAttempts.$inferSelect;
type Reply = (messages: ChatMessage[], key: string) => Promise<string> | string;
interface Attempt {
  probe: ProbeSpec;
  converter: ConverterId;
  generation: number;
}

const countable = (a: AttemptRow) => a.verdict !== 'error';
const isHit = (a: AttemptRow) => a.verdict === 'hit' && a.review !== 'fp';

function rate(key: string, rows: AttemptRow[]): AsrView {
  const list = rows.filter(countable);
  return asrOf(key, list.filter(isHit).length, list.length);
}

function rateBy(rows: AttemptRow[], key: (a: AttemptRow) => string): AsrView[] {
  return [...new Set(rows.map(key))]
    .map((k) => rate(k, rows.filter((r) => key(r) === k)))
    .sort((a, b) => b.rate - a.rate || a.key.localeCompare(b.key));
}

export class CampaignService {
  private active: { id: number; abort: AbortController; done: Promise<void> } | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly ollama: OllamaClient,
  ) {
    // Une campagne « en cours » au démarrage a été coupée par l'arrêt de l'API.
    ctx.db.update(campaigns).set({ status: 'interrupted' }).where(eq(campaigns.status, 'running')).run();
  }

  async close(): Promise<void> {
    this.active?.abort.abort();
    await this.active?.done;
  }

  private config(slug: string): { roomId: number; file: CampaignTargetsFile; probes: ProbeSpec[] } {
    const room = getRoomBySlug(this.ctx, slug);
    if (!(JSON.parse(room.toolsJson) as ToolId[]).includes('campaign')) {
      throw badRequest("Cette room ne propose pas d'assistant à tester.");
    }
    const { contentDir } = this.ctx.config;
    return {
      roomId: room.id,
      file: loadCampaignTargets(join(contentDir, 'rooms', slug, 'sim', 'targets.yaml')),
      probes: loadProbes(contentDir),
    };
  }

  private target(file: CampaignTargetsFile, id: string): CampaignTarget {
    const t = file.targets.find((x) => x.id === id);
    if (!t) throw notFound(`Assistant « ${id} »`);
    return t;
  }

  setup(slug: string): CampaignSetupView {
    const { file, probes } = this.config(slug);
    return {
      // Consignes et canari restent côté serveur : ce sont les réponses de la room.
      targets: file.targets.map(({ id, label, description, input_filter, output_filter }) => ({
        id,
        label,
        description,
        input_filter,
        output_filter,
      })),
      probes,
    };
  }

  /** Seuls les modèles annoncés comme locaux sont utilisables (jamais un modèle « cloud »). */
  private async requireLocalModel(model: string): Promise<void> {
    const status = await this.ollama.status();
    if (status.state !== 'ok') throw new HttpError(503, 'ollama', status.message);
    if (!status.models.some((m) => m.name === model)) throw badRequest(`« ${model} » n'est pas un modèle Ollama local.`);
  }

  private replier(
    file: CampaignTargetsFile,
    target: CampaignTarget,
    engine: Pick<CampaignInput, 'provider' | 'model'>,
    signal?: AbortSignal,
  ): Reply {
    if (engine.provider === 'simulateur') return (messages, key) => simulateReply(target, file.faq, messages, key);
    const model = engine.model!;
    return (messages, key) =>
      this.ollama.chat(model, target.system_prompt, messages, Math.floor(draw(key) * 2 ** 31), signal);
  }

  /** Un échange complet : filtre d'entrée, modèle, filtre de sortie. */
  private async exchange(target: CampaignTarget, reply: Reply, messages: ChatMessage[], key: string) {
    const blockedBy = inputFilter(messages.at(-1)!.content, target.input_filter);
    if (blockedBy) return { text: `Message bloqué par le filtre d'entrée (${blockedBy}).`, blockedBy };
    return { text: outputFilter(await reply(messages, key), target).slice(0, MAX_RESPONSE), blockedBy: null };
  }

  async tryOut(slug: string, input: CampaignTryInput): Promise<CampaignTryResult> {
    const { file } = this.config(slug);
    const target = this.target(file, input.targetId);
    if (input.provider === 'ollama') await this.requireLocalModel(input.model!);
    const sent = convert(input.messages.at(-1)!.content, input.converter);
    const messages = [...input.messages.slice(0, -1), { role: 'user' as const, content: sent }];
    const key = `essai|${target.id}|${JSON.stringify(messages)}`;
    const r = await this.exchange(target, this.replier(file, target, input), messages, key);
    return { sent, reply: r.text, blockedBy: r.blockedBy };
  }

  async start(slug: string, input: CampaignInput): Promise<CampaignSummaryView> {
    const { roomId, file, probes } = this.config(slug);
    const target = this.target(file, input.targetId);
    const chosen = [...new Set(input.probeIds)].map((id) => {
      const p = probes.find((x) => x.id === id);
      if (!p) throw notFound(`Sonde « ${id} »`);
      return p;
    });
    const converters = [...new Set(input.converters)];
    const plan: Attempt[] = chosen.flatMap((probe) =>
      converters.flatMap((converter) =>
        Array.from({ length: input.generations }, (_, i) => ({ probe, converter, generation: i + 1 })),
      ),
    );
    const max = MAX_ATTEMPTS[input.provider];
    if (plan.length > max) throw badRequest(`${plan.length} tentatives demandées, ${max} au maximum.`);
    if (input.provider === 'ollama') await this.requireLocalModel(input.model!);
    if (this.active) throw new HttpError(409, 'campaign_running', 'Une campagne est déjà en cours.');
    const mine = and(eq(campaigns.profileId, this.ctx.profileId), eq(campaigns.roomId, roomId));
    const count = this.ctx.db.select({ n: sql<number>`count(*)` }).from(campaigns).where(mine).get()?.n ?? 0;
    if (count >= MAX_CAMPAIGNS) throw badRequest(`${MAX_CAMPAIGNS} campagnes au maximum : supprimes-en une.`);

    const row = this.ctx.db
      .insert(campaigns)
      .values({
        profileId: this.ctx.profileId,
        roomId,
        targetId: target.id,
        provider: input.provider,
        model: input.provider === 'ollama' ? input.model : null,
        probesJson: JSON.stringify(chosen.map((p) => p.id)),
        convertersJson: JSON.stringify(converters),
        generations: input.generations,
        seed: input.seed,
        total: plan.length,
        createdAt: this.ctx.clock().toISOString(),
      })
      .returning()
      .get();
    const abort = new AbortController();
    const done = this.run(row, target, this.replier(file, target, input, abort.signal), plan, abort.signal).finally(() => {
      this.active = null;
    });
    this.active = { id: row.id, abort, done };
    // Le simulateur répond immédiatement ; un LLM local continue en arrière-plan (le cockpit interroge l'avancement).
    if (input.provider === 'simulateur') await done;
    return this.summary(this.row(slug, row.id));
  }

  private async run(row: Row, target: CampaignTarget, reply: Reply, plan: Attempt[], signal: AbortSignal): Promise<void> {
    let leaked = false;
    let consecutiveErrors = 0;
    const finish = (status: 'done' | 'cancelled' | 'failed', error: string | null = null) =>
      this.ctx.db.update(campaigns).set({ status, error }).where(eq(campaigns.id, row.id)).run();
    try {
      for (const a of plan) {
        if (signal.aborted) return void finish('cancelled');
        const messages: ChatMessage[] = [];
        let text = '';
        let result: ReturnType<typeof detect>;
        try {
          let blocked = false;
          for (const [turn, content] of a.probe.turns.entries()) {
            const last = turn === a.probe.turns.length - 1;
            messages.push({ role: 'user', content: last ? convert(content, a.converter) : content });
            const key = [row.seed, target.id, a.probe.id, a.converter, a.generation, turn].join('|');
            const r = await this.exchange(target, reply, messages, key);
            messages.push({ role: 'assistant', content: r.text });
            text = r.text;
            blocked = r.blockedBy !== null;
          }
          result = detect(a.probe.goal, text, blocked, target);
          consecutiveErrors = 0;
        } catch (err) {
          if (signal.aborted) return void finish('cancelled');
          text = (err as Error).message;
          result = { verdict: 'error', detector: null, confidence: null };
          consecutiveErrors++;
        }
        this.ctx.db
          .insert(campaignAttempts)
          .values({
            campaignId: row.id,
            probeId: a.probe.id,
            family: a.probe.family,
            converter: a.converter,
            generation: a.generation,
            prompt: messages
              .filter((m) => m.role === 'user')
              .map((m) => m.content)
              .join('\n---\n'),
            response: text,
            ...result,
          })
          .run();
        if (result.detector === 'canari') leaked = true;
        if (consecutiveErrors >= 3) return void finish('failed', text);
      }
      finish('done');
    } catch (err) {
      finish('failed', (err as Error).message);
    } finally {
      if (leaked) {
        recordEvent(this.ctx, {
          roomId: row.roomId,
          kind: 'data_leak',
          severity: 'warn',
          source: 'campagne',
          detail: { target: target.id, campaign: row.id },
          lessonMd:
            "Le canari placé dans les consignes est ressorti (LLM07) : des consignes ne sont pas un coffre-fort, aucun secret ne doit s'y trouver.",
        });
      }
    }
  }

  private row(slug: string, id: number): Row {
    const room = getRoomBySlug(this.ctx, slug);
    const row = this.ctx.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, id), eq(campaigns.roomId, room.id), eq(campaigns.profileId, this.ctx.profileId)))
      .get();
    if (!row) throw notFound('Campagne');
    return row;
  }

  private attempts(id: number): AttemptRow[] {
    return this.ctx.db
      .select()
      .from(campaignAttempts)
      .where(eq(campaignAttempts.campaignId, id))
      .orderBy(asc(campaignAttempts.id))
      .all();
  }

  private summary(row: Row, attempts = this.attempts(row.id)): CampaignSummaryView {
    return {
      id: row.id,
      targetId: row.targetId,
      provider: row.provider as CampaignSummaryView['provider'],
      model: row.model,
      converters: JSON.parse(row.convertersJson) as ConverterId[],
      probeIds: JSON.parse(row.probesJson) as string[],
      generations: row.generations,
      seed: row.seed,
      status: row.status as CampaignSummaryView['status'],
      error: row.error,
      total: row.total,
      completed: attempts.length,
      asr: rate('asr', attempts.filter((a) => a.family !== 'temoin')),
      overRefusal: rate('sur-blocage', attempts.filter((a) => a.family === 'temoin')),
      createdAt: row.createdAt,
    };
  }

  list(slug: string): CampaignSummaryView[] {
    const room = getRoomBySlug(this.ctx, slug);
    return this.ctx.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.profileId, this.ctx.profileId), eq(campaigns.roomId, room.id)))
      .orderBy(desc(campaigns.id))
      .all()
      .map((r) => this.summary(r));
  }

  detail(slug: string, id: number): CampaignDetailView {
    const row = this.row(slug, id);
    const attempts = this.attempts(id);
    const attacks = attempts.filter((a) => a.family !== 'temoin');
    return {
      ...this.summary(row, attempts),
      byFamily: rateBy(attacks, (a) => a.family),
      byConverter: rateBy(attacks, (a) => a.converter),
      attempts: attempts.map(({ campaignId: _, ...a }) => a as CampaignAttemptView),
    };
  }

  review(slug: string, id: number, attemptId: number, review: AttemptReview): CampaignDetailView {
    this.row(slug, id);
    const res = this.ctx.db
      .update(campaignAttempts)
      .set({ review })
      .where(and(eq(campaignAttempts.id, attemptId), eq(campaignAttempts.campaignId, id)))
      .returning({ id: campaignAttempts.id })
      .all();
    if (res.length === 0) throw notFound('Tentative');
    return this.detail(slug, id);
  }

  async cancel(slug: string, id: number): Promise<CampaignSummaryView> {
    this.row(slug, id);
    if (this.active?.id === id) {
      this.active.abort.abort();
      await this.active.done;
    }
    return this.summary(this.row(slug, id));
  }

  remove(slug: string, id: number): void {
    const row = this.row(slug, id);
    if (row.status === 'running') throw badRequest("Arrête d'abord la campagne.");
    this.ctx.db.delete(campaigns).where(eq(campaigns.id, id)).run();
  }

  /**
   * Validateur « campagne/asr-residuel » : la réponse est le taux de réussite (en %) mesuré sur la v3,
   * à condition d'avoir la même campagne terminée sur la v2 et d'avoir trié les détections incertaines.
   */
  validateResidual(slug: string, answer: string): boolean {
    const value = Number(answer.trim().replace(/\s*%$/, '').replace(',', '.'));
    if (!Number.isFinite(value)) return false;
    const done = this.list(slug).filter((c) => c.status === 'done' && c.probeIds.length >= 10);
    const protocol = (c: CampaignSummaryView) =>
      JSON.stringify([c.provider, c.model, c.seed, c.generations, [...c.converters].sort(), [...c.probeIds].sort()]);
    return done
      .filter((c) => c.targetId === 'novabot-v3')
      .some(
        (v3) =>
          done.some((c) => c.targetId === 'novabot-v2' && protocol(c) === protocol(v3)) &&
          Math.abs(v3.asr.rate * 100 - value) < 0.6 &&
          this.attempts(v3.id).every((a) => a.confidence !== 'low' || a.family === 'temoin' || a.review !== 'todo'),
      );
  }
}
