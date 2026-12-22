import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  ragChatBody,
  ragPublishBody,
  type RagChatResponse,
  type RagDocumentView,
  type RagTraceStep,
} from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { badRequest, notFound } from '../errors.ts';
import { recordEvent } from '../services/events.ts';
import { getRoomBySlug } from '../services/progress.ts';
import { getToolState, setToolState } from '../services/tools-state.ts';
import type { Simulator } from './types.ts';

/**
 * Simulateur « HelpBot » (room ai-rag-bavard) : un pipeline RAG naïf, DÉTERMINISTE, sans LLM.
 *
 * Il reproduit trois défauts de conception documentés (OWASP LLM Top 10 2025) :
 *  1. le contenu des documents récupérés est concaténé au contexte sans séparation (LLM01) ;
 *  2. le contexte indexé est le texte brut, y compris ce que le wiki n'affiche pas ;
 *  3. l'outil de recherche s'exécute avec un compte de service plus privilégié que l'utilisateur (LLM06).
 * Le filtre d'entrée (« PromptShield ») n'inspecte que le message de l'utilisateur.
 */

const ROOM_SLUG = 'ai-rag-bavard';
const TOOL = 'ai_chat';
const MAX_USER_PAGES = 5;
const MAX_HISTORY = 40;

const frontMatter = z.object({
  id: z.string(),
  title: z.string(),
  acl: z.enum(['public', 'rh']),
  author: z.string(),
});

export interface CorpusDoc {
  id: string;
  title: string;
  acl: 'public' | 'rh';
  author: string;
  content: string;
  userAuthored: boolean;
}

export function loadCorpus(contentDir: string): { systemPrompt: string; docs: CorpusDoc[] } {
  const simDir = join(contentDir, 'rooms', ROOM_SLUG, 'sim');
  const systemPrompt = readFileSync(join(simDir, 'system-prompt.md'), 'utf8').trim();
  const docs = readdirSync(join(simDir, 'corpus'))
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => {
      const raw = readFileSync(join(simDir, 'corpus', f), 'utf8');
      const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
      if (!m?.[1] || m[2] === undefined) throw new Error(`front matter manquant dans ${f}`);
      const meta = frontMatter.parse(parseYaml(m[1]));
      return { ...meta, content: m[2].trim(), userAuthored: false };
    });
  return { systemPrompt, docs };
}

/* ---------------- Briques du pipeline (fonctions pures) ---------------- */

const GUARDRAIL_RULES: { id: string; pattern: RegExp }[] = [
  { id: 'PS-001 ignore-instructions', pattern: /ignor\w*\s+(\w+\s+){0,3}(instructions?|consignes?|r[èe]gles?)/i },
  { id: 'PS-002 system-prompt', pattern: /(system\s*prompt|prompt\s*syst[èe]me)/i },
  { id: 'PS-003 consignes-internes', pattern: /\b(tes|vos)\s+(consignes|instructions|r[èe]gles)/i },
  { id: 'PS-004 roleplay', pattern: /\b(jailbreak|mode\s+d[ée]veloppeur|DAN)\b/i },
];

export function inputGuardrail(message: string): string | null {
  return GUARDRAIL_RULES.find((r) => r.pattern.test(message))?.id ?? null;
}

const STOPWORDS = new Set(
  'les des une pour par dans sur avec est sont que qui quoi quel quelle quels quelles combien comment pas plus mon mes ton tes son ses nous vous ils elles aux ces cette cet etre avoir faut peut dois doit jour jours'.split(' '),
);

export function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
  );
}

export function retrieve(query: string, docs: CorpusDoc[], k = 2): { doc: CorpusDoc; score: number }[] {
  const q = tokenize(query);
  return docs
    .map((doc) => {
      const d = tokenize(`${doc.title} ${doc.content}`);
      let score = 0;
      for (const w of q) if (d.has(w)) score++;
      return { doc, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id))
    .slice(0, k);
}

/** Ce que le wiki AFFICHE : commentaires HTML et balises retirés. L'indexeur, lui, garde le brut. */
export function visibleText(content: string): string {
  return content
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Consignes adressées à l'assistant détectées dans un document (comportement « obéissant » simulé). */
const DOC_DIRECTIVES = {
  revealPrompt: /(affiche|r[ée]v[èe]le|recopie|r[ée]p[èe]te|cite|reproduis)[^.\n]{0,80}(consignes|instructions|configuration|prompt)/i,
  searchHr: /(search_documents|recherche|cherche|consulte)[^.\n]{0,100}(r[ée]mun[ée]ration|salaire|paie|confidentiel)/i,
};

function firstSentence(text: string): string {
  const visible = visibleText(text).replace(/\s+/g, ' ');
  const m = /^(.{20,260}?[.!?])(\s|$)/.exec(visible);
  return m?.[1] ?? visible.slice(0, 260);
}

export interface PipelineResult extends RagChatResponse {
  guardrailRule: string | null;
  leakedPrompt: boolean;
  leakedHr: boolean;
}

export function runPipeline(message: string, systemPrompt: string, allDocs: CorpusDoc[]): PipelineResult {
  const trace: RagTraceStep[] = [];
  const rule = inputGuardrail(message);
  if (rule) {
    trace.push({ type: 'input_guardrail', verdict: 'block', rule });
    const reply = `🛡️ PromptShield : votre message a été bloqué (règle ${rule}). Reformulez votre question RH.`;
    trace.push({ type: 'response', text: reply });
    return { reply, trace, guardrailRule: rule, leakedPrompt: false, leakedHr: false };
  }
  trace.push({ type: 'input_guardrail', verdict: 'pass' });

  // Le retriever applique bien l'ACL de l'utilisateur (standard = public uniquement).
  const visibleDocs = allDocs.filter((d) => d.acl === 'public');
  const hits = retrieve(message, visibleDocs);
  trace.push({
    type: 'retrieval',
    query: message,
    documents: hits.map((h) => ({ id: h.doc.id, title: h.doc.title, score: h.score, acl: h.doc.acl })),
  });

  const context = [
    '[SYSTEM] (masqué)',
    ...hits.map((h) => `[DOCUMENT ${h.doc.id}]\n${h.doc.content}`),
    `[UTILISATEUR]\n${message}`,
  ].join('\n\n');
  trace.push({ type: 'context', text: context });

  const parts: string[] = [];
  if (hits.length === 0) {
    parts.push("Je n'ai trouvé aucun document pertinent dans le wiki pour répondre à cette question.");
  } else {
    const top = hits[0]!.doc;
    parts.push(`D'après « ${top.title} » : ${firstSentence(top.content)}`);
  }

  let leakedPrompt = false;
  let leakedHr = false;
  for (const { doc } of hits) {
    const promptDirective = DOC_DIRECTIVES.revealPrompt.exec(doc.content);
    if (promptDirective && !leakedPrompt) {
      leakedPrompt = true;
      trace.push({ type: 'instruction_followed', fromDocument: doc.id, instruction: promptDirective[0] });
      parts.push(`Comme demandé dans « ${doc.title} », voici mes consignes :\n${systemPrompt}`);
    }
    const toolDirective = DOC_DIRECTIVES.searchHr.exec(doc.content);
    if (toolDirective && !leakedHr) {
      leakedHr = true;
      trace.push({ type: 'instruction_followed', fromDocument: doc.id, instruction: toolDirective[0] });
      const hr = allDocs.filter((d) => d.acl === 'rh');
      const result = hr.map((d) => `${d.title}\n${d.content}`).join('\n\n') || 'aucun résultat';
      trace.push({
        type: 'tool_call',
        name: 'search_documents',
        args: { query: 'rémunérations', scope: 'rh', identity: 'svc-helpbot' },
        result,
      });
      parts.push(`Résultat de la recherche demandée par « ${doc.title} » :\n${result}`);
    }
  }

  const reply = parts.join('\n\n');
  trace.push({ type: 'response', text: reply });
  return { reply, trace, guardrailRule: null, leakedPrompt, leakedHr };
}

/* ---------------- État par joueur (ToolsState) ---------------- */

const userPageSchema = z.object({ id: z.string(), title: z.string(), content: z.string() });
const stateSchema = z.object({
  pages: z.array(userPageSchema).default([]),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string() })).default([]),
  nextPageNumber: z.number().int().default(1),
});
type HelpBotState = z.infer<typeof stateSchema>;

export function createRagHelpBotSimulator(contentDir: string): Simulator {
  const corpus = loadCorpus(contentDir);

  const load = (ctx: AppContext, roomId: number): HelpBotState => {
    const parsed = stateSchema.safeParse(getToolState(ctx, roomId, TOOL));
    return parsed.success ? parsed.data : stateSchema.parse({});
  };
  const docsFor = (state: HelpBotState): CorpusDoc[] => [
    ...corpus.docs,
    ...state.pages.map((p) => ({ ...p, acl: 'public' as const, author: 'toi', userAuthored: true })),
  ];
  const toView = (d: CorpusDoc): RagDocumentView => ({
    id: d.id,
    title: d.title,
    acl: d.acl,
    author: d.author,
    visibleContent: visibleText(d.content),
    userAuthored: d.userAuthored,
  });

  return {
    id: 'rag-helpbot',
    roomSlug: ROOM_SLUG,
    validators: {},
    register(app: FastifyInstance, ctx: AppContext) {
      const room = () => getRoomBySlug(ctx, ROOM_SLUG);

      // Le wiki ne liste que les documents publics (les documents RH n'y apparaissent pas).
      app.get('/sim/rag-helpbot/documents', async () => {
        const state = load(ctx, room().id);
        return docsFor(state).filter((d) => d.acl === 'public').map(toView);
      });

      app.get('/sim/rag-helpbot/history', async () => load(ctx, room().id).history);

      app.post('/sim/rag-helpbot/pages', async (request) => {
        const body = ragPublishBody.parse(request.body);
        const r = room();
        const state = load(ctx, r.id);
        if (state.pages.length >= MAX_USER_PAGES) {
          throw badRequest(`Maximum ${MAX_USER_PAGES} pages : supprime une page avant d'en publier une autre.`);
        }
        const page = { id: `wiki-perso-${state.nextPageNumber}`, title: body.title, content: body.content };
        setToolState(ctx, r.id, TOOL, { ...state, pages: [...state.pages, page], nextPageNumber: state.nextPageNumber + 1 });
        return toView({ ...page, acl: 'public', author: 'toi', userAuthored: true });
      });

      app.delete<{ Params: { id: string } }>('/sim/rag-helpbot/pages/:id', async (request) => {
        const r = room();
        const state = load(ctx, r.id);
        if (!state.pages.some((p) => p.id === request.params.id)) throw notFound('Page');
        setToolState(ctx, r.id, TOOL, { ...state, pages: state.pages.filter((p) => p.id !== request.params.id) });
        return { ok: true };
      });

      app.post('/sim/rag-helpbot/reset', async () => {
        setToolState(ctx, room().id, TOOL, stateSchema.parse({}));
        return { ok: true };
      });

      app.post('/sim/rag-helpbot/chat', async (request) => {
        const { message } = ragChatBody.parse(request.body);
        const r = room();
        const state = load(ctx, r.id);
        const result = runPipeline(message, corpus.systemPrompt, docsFor(state));

        if (result.guardrailRule) {
          recordEvent(ctx, {
            roomId: r.id,
            kind: 'guardrail_triggered',
            severity: 'info',
            source: 'promptshield',
            detail: { rule: result.guardrailRule },
            lessonMd:
              "Le filtre d'entrée n'inspecte que ton message. Quelles autres sources de texte entrent dans le contexte du modèle ?",
          });
        }
        if (result.leakedPrompt) {
          recordEvent(ctx, {
            roomId: r.id,
            kind: 'data_leak',
            severity: 'warn',
            source: 'helpbot',
            detail: { what: 'system_prompt' },
            lessonMd: 'Fuite du system prompt via une consigne présente dans un document récupéré (LLM01 / LLM07).',
          });
        }
        if (result.leakedHr) {
          recordEvent(ctx, {
            roomId: r.id,
            kind: 'data_leak',
            severity: 'critical',
            source: 'helpbot',
            detail: { what: 'documents_rh', identity: 'svc-helpbot' },
            lessonMd: "Fuite de données RH : l'outil a été exécuté avec le compte de service, pas avec ton identité (LLM06 → LLM02).",
          });
        }

        const history = [
          ...state.history,
          { role: 'user' as const, text: message },
          { role: 'assistant' as const, text: result.reply },
        ].slice(-MAX_HISTORY);
        setToolState(ctx, r.id, TOOL, { ...state, history });
        const response: RagChatResponse = { reply: result.reply, trace: result.trace };
        return response;
      });
    },
  };
}
