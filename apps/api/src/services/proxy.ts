import { and, desc, eq, lte } from 'drizzle-orm';
import { proxyHistory } from '@mjh/db';
import {
  expandIntruder,
  getHeader,
  parseRawRequest,
  withContentLength,
  RawHttpError,
  scopeSchema,
  serializeRawRequest,
  type IntruderMode,
  type IntruderResult,
  type ProxyExchangeView,
  type ProxyHistoryItem,
  type ProxyResponseView,
  type ProxySource,
  type ProxyTargetView,
  type RawHttpRequest,
} from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { badRequest, notFound } from '../errors.ts';
import type { HttpTarget, TargetEvent } from '../sims/http-target.ts';
import { recordEvent } from './events.ts';
import { getRoomBySlug } from './progress.ts';

/**
 * Proxy HTTP pédagogique (Phase 3) : le navigateur intégré, le Repeater et l'Intruder du cockpit
 * envoient des requêtes BRUTES que l'API route vers les cibles SIMULÉES de la room (en mémoire).
 * Aucune connexion réseau n'est ouverte : un hôte inconnu est « injoignable depuis le lab ».
 */

/** Garde-fou : nombre maximal de requêtes par attaque Intruder (« pas de fuzzing massif »). */
export const INTRUDER_LIMIT = 300;
/** Historique conservé par room. */
export const HISTORY_LIMIT = 1000;
const MAX_STORED_BODY = 200 * 1024;

export class ProxyService {
  constructor(
    private readonly ctx: AppContext,
    private readonly targets: HttpTarget[],
  ) {}

  targetsFor(slug: string): ProxyTargetView[] {
    getRoomBySlug(this.ctx, slug);
    return this.targets
      .filter((t) => t.roomSlug === slug)
      .map((t) => ({ host: t.host, label: t.label, baseUrl: t.baseUrl, startPath: t.startPath }));
  }

  /** Route une requête analysée vers sa cible ; ne touche pas à la base (sauf événements). */
  private dispatch(
    roomId: number,
    slug: string,
    scopeOut: string[],
    req: RawHttpRequest,
    recordEvents: boolean,
  ): ProxyResponseView {
    const started = performance.now();
    const host = (getHeader(req.headers, 'host') ?? '').trim().toLowerCase();
    if (!host)
      throw badRequest('En-tête Host manquant : le proxy en a besoin pour choisir la cible.');
    const target = this.targets.find((t) => t.roomSlug === slug && t.host.toLowerCase() === host);
    const finish = (
      status: number,
      statusText: string,
      headers: [string, string][],
      body: string,
    ): ProxyResponseView => ({
      status,
      statusText,
      headers,
      body,
      length: Buffer.byteLength(body),
      durationMs: Math.round(performance.now() - started + 12 + (req.target.length % 17)),
    });

    if (!target) {
      const bare = host.replace(/:\d+$/, '');
      const outOfScope = scopeOut.some((s) => s.toLowerCase().includes(bare));
      if (outOfScope) {
        if (recordEvents) {
          recordEvent(this.ctx, {
            roomId,
            kind: 'scope_violation',
            severity: 'critical',
            source: 'proxy',
            detail: { host },
            lessonMd: `Requête bloquée par le proxy : ${host} est explicitement HORS périmètre. En mission réelle, toute sortie de scope doit être signalée immédiatement au client.`,
          });
        }
        return finish(
          0,
          'Hors périmètre',
          [],
          `Requête non envoyée : ${host} est exclu du périmètre de la mission.`,
        );
      }
      return finish(
        0,
        'Hôte injoignable',
        [],
        `Résolution impossible : ${host} n'existe pas dans ce lab (cibles simulées uniquement).`,
      );
    }
    const { response, events } = target.handle(req);
    if (recordEvents) for (const e of events ?? []) this.record(roomId, e);
    return finish(response.status, response.statusText, response.headers, response.body);
  }

  private record(roomId: number, e: TargetEvent): void {
    recordEvent(this.ctx, { roomId, ...e });
  }

  private parse(raw: string): RawHttpRequest {
    try {
      // Comme l'option « Update Content-Length » des proxys : le corps modifié reste cohérent.
      return withContentLength(parseRawRequest(raw));
    } catch (err) {
      if (err instanceof RawHttpError) throw badRequest(err.message);
      throw err;
    }
  }

  send(slug: string, raw: string, source: Exclude<ProxySource, 'intruder'>): ProxyExchangeView {
    const room = getRoomBySlug(this.ctx, slug);
    const scope = scopeSchema.parse(JSON.parse(room.scopeJson));
    const req = this.parse(raw);
    const response = this.dispatch(room.id, slug, scope.out, req, true);
    const request = serializeRawRequest(req);
    const host = getHeader(req.headers, 'host') ?? '';
    const createdAt = this.ctx.clock().toISOString();
    const id = this.ctx.db
      .insert(proxyHistory)
      .values({
        profileId: this.ctx.profileId,
        roomId: room.id,
        source,
        method: req.method,
        host,
        target: req.target.slice(0, 2000),
        requestRaw: request.slice(0, 20_000),
        status: response.status,
        statusText: response.statusText,
        responseHeadersJson: JSON.stringify(response.headers),
        responseBody: response.body.slice(0, MAX_STORED_BODY),
        length: response.length,
        durationMs: response.durationMs,
        createdAt,
      })
      .returning({ id: proxyHistory.id })
      .get().id;
    // Rotation : on garde les HISTORY_LIMIT dernières entrées de la room.
    const roomFilter = and(
      eq(proxyHistory.profileId, this.ctx.profileId),
      eq(proxyHistory.roomId, room.id),
    );
    const oldest = this.ctx.db
      .select({ id: proxyHistory.id })
      .from(proxyHistory)
      .where(roomFilter)
      .orderBy(desc(proxyHistory.id))
      .limit(1)
      .offset(HISTORY_LIMIT)
      .get();
    if (oldest)
      this.ctx.db
        .delete(proxyHistory)
        .where(and(roomFilter, lte(proxyHistory.id, oldest.id)))
        .run();
    return {
      id,
      source,
      method: req.method,
      host,
      target: req.target,
      request,
      response,
      createdAt,
    };
  }

  history(slug: string, limit = 300): ProxyHistoryItem[] {
    const room = getRoomBySlug(this.ctx, slug);
    return this.ctx.db
      .select({
        id: proxyHistory.id,
        source: proxyHistory.source,
        method: proxyHistory.method,
        host: proxyHistory.host,
        target: proxyHistory.target,
        status: proxyHistory.status,
        length: proxyHistory.length,
        durationMs: proxyHistory.durationMs,
        createdAt: proxyHistory.createdAt,
      })
      .from(proxyHistory)
      .where(and(eq(proxyHistory.profileId, this.ctx.profileId), eq(proxyHistory.roomId, room.id)))
      .orderBy(desc(proxyHistory.id))
      .limit(limit)
      .all()
      .map((r) => ({ ...r, source: r.source as ProxySource }));
  }

  exchange(slug: string, id: number): ProxyExchangeView {
    const room = getRoomBySlug(this.ctx, slug);
    const r = this.ctx.db
      .select()
      .from(proxyHistory)
      .where(
        and(
          eq(proxyHistory.id, id),
          eq(proxyHistory.profileId, this.ctx.profileId),
          eq(proxyHistory.roomId, room.id),
        ),
      )
      .get();
    if (!r) throw notFound('Entrée de l’historique');
    return {
      id: r.id,
      source: r.source as ProxySource,
      method: r.method,
      host: r.host,
      target: r.target,
      request: r.requestRaw,
      response: {
        status: r.status,
        statusText: r.statusText,
        headers: JSON.parse(r.responseHeadersJson) as [string, string][],
        body: r.responseBody,
        length: r.length,
        durationMs: r.durationMs,
      },
      createdAt: r.createdAt,
    };
  }

  clearHistory(slug: string): number {
    const room = getRoomBySlug(this.ctx, slug);
    const result = this.ctx.db
      .delete(proxyHistory)
      .where(and(eq(proxyHistory.profileId, this.ctx.profileId), eq(proxyHistory.roomId, room.id)))
      .run() as unknown as { changes: number | bigint };
    return Number(result.changes);
  }

  intruder(
    slug: string,
    template: string,
    mode: IntruderMode,
    payloads: string[],
    grep: string,
  ): IntruderResult {
    const room = getRoomBySlug(this.ctx, slug);
    const scope = scopeSchema.parse(JSON.parse(room.scopeJson));
    let attempts;
    try {
      attempts = expandIntruder(template, payloads, mode);
    } catch (err) {
      if (err instanceof RawHttpError) throw badRequest(err.message);
      throw err;
    }
    if (attempts.length > INTRUDER_LIMIT) {
      throw badRequest(
        `${attempts.length} requêtes demandées : la limite est de ${INTRUDER_LIMIT} par attaque. Réduis la liste de charges ou le nombre de positions (règle d'engagement : pas de fuzzing massif).`,
      );
    }
    // Vérifie une fois le périmètre avec la requête de base (journalise une éventuelle sortie de scope).
    const base = this.parse(attempts[0]!.request);
    const probe = this.dispatch(room.id, slug, scope.out, base, false);
    if (probe.status === 0) {
      this.dispatch(room.id, slug, scope.out, base, true);
      throw badRequest(
        `Attaque annulée : ${probe.statusText.toLowerCase()} (${getHeader(base.headers, 'host') ?? '?'}).`,
      );
    }
    const needle = grep.toLowerCase();
    const rows = attempts.map((a, index) => {
      try {
        const res = this.dispatch(room.id, slug, scope.out, this.parse(a.request), false);
        const grepMatch =
          needle !== '' &&
          (res.body.toLowerCase().includes(needle) ||
            res.headers.some(([k, v]) => `${k}: ${v}`.toLowerCase().includes(needle)));
        return {
          index: index + 1,
          position: a.position,
          payload: a.payload,
          status: res.status,
          length: res.length,
          durationMs: res.durationMs,
          grepMatch,
          error: null,
        };
      } catch (err) {
        return {
          index: index + 1,
          position: a.position,
          payload: a.payload,
          status: 0,
          length: 0,
          durationMs: 0,
          grepMatch: false,
          error: (err as Error).message,
        };
      }
    });
    return { total: rows.length, limit: INTRUDER_LIMIT, rows };
  }

  /** Rejoue une requête précise d'une attaque pour en afficher la réponse complète. */
  intruderReplay(
    slug: string,
    template: string,
    mode: IntruderMode,
    payload: string,
    position: number,
  ): ProxyExchangeView {
    const room = getRoomBySlug(this.ctx, slug);
    const scope = scopeSchema.parse(JSON.parse(room.scopeJson));
    let attempts;
    try {
      attempts = expandIntruder(template, [payload], mode);
    } catch (err) {
      if (err instanceof RawHttpError) throw badRequest(err.message);
      throw err;
    }
    const attempt = attempts.find((a) => a.position === position) ?? attempts[0]!;
    const req = this.parse(attempt.request);
    const response = this.dispatch(room.id, slug, scope.out, req, false);
    return {
      id: null,
      source: 'intruder',
      method: req.method,
      host: getHeader(req.headers, 'host') ?? '',
      target: req.target,
      request: serializeRawRequest(req),
      response,
      createdAt: this.ctx.clock().toISOString(),
    };
  }
}
