import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { webSimRequestBody, type WebSimRequest, type WebSimResponse } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { recordEvent } from '../services/events.ts';
import { getRoomBySlug } from '../services/progress.ts';
import { httpResponse, type HttpTarget } from './http-target.ts';
import type { Simulator } from './types.ts';

/**
 * Simulateur « InvoiceHub derrière ShieldGate » (room web-waf-capricieux).
 *
 * Objectif pédagogique : illustrer un écart d'interprétation (CWE-174) entre un filtre à
 * signatures, qui inspecte la requête brute, et une application qui décode deux fois.
 * Tout est simulé : le « système de fichiers » est un dictionnaire chargé depuis
 * content/rooms/web-waf-capricieux/sim/filesystem.yaml. Aucune requête réseau, aucun accès disque.
 */

const ROOM_SLUG = 'web-waf-capricieux';
const ORIGIN = 'https://10.10.20.9:8443';

const fsSchema = z.object({ base_dir: z.string(), files: z.record(z.string(), z.string()) });
export type VirtualFs = z.infer<typeof fsSchema>;

export function loadVirtualFs(contentDir: string): VirtualFs {
  const raw = readFileSync(join(contentDir, 'rooms', ROOM_SLUG, 'sim', 'filesystem.yaml'), 'utf8');
  return fsSchema.parse(parseYaml(raw));
}

interface WafRule {
  id: string;
  description: string;
  test: (rawLower: string) => boolean;
}

/** Règles de signature : elles portent sur la requête BRUTE (non décodée), comme beaucoup de WAF simples. */
export const WAF_RULES: WafRule[] = [
  {
    id: 'SG-TRAV-001',
    description: 'Séquence de remontée de répertoire en clair',
    test: (s) => s.includes('../') || s.includes('..\\'),
  },
  {
    id: 'SG-TRAV-002',
    description: 'Séquence de remontée encodée une fois',
    test: (s) => ['%2e%2e%2f', '%2e%2e/', '..%2f', '%2e%2e%5c', '..%5c', '%2e./', '.%2e/'].some((p) => s.includes(p)),
  },
  {
    id: 'SG-LFI-003',
    description: 'Fichier système sensible connu',
    test: (s) => ['etc/passwd', 'etc%2fpasswd', 'etc/shadow', '/proc/self'].some((p) => s.includes(p)),
  },
];

const BASE_HEADERS = {
  server: 'nginx/1.24.0 (Ubuntu)',
  'x-powered-by': 'InvoiceHub/2.3.1',
  'x-waf': 'ShieldGate/1.4',
};

const HOME_PAGE = `<!doctype html>
<html lang="fr"><head><title>InvoiceHub - Mes factures</title></head>
<body>
  <h1>InvoiceHub</h1>
  <ul>
    <li><a href="/download?file=facture-2026-01.pdf">Facture F-2026-01</a></li>
    <li><a href="/download?file=facture-2026-02.pdf">Facture F-2026-02</a></li>
  </ul>
  <footer>InvoiceHub 2.3.1 — Nouveauté : compatibilité avec les anciens liens de factures encodés.</footer>
</body></html>`;

function response(status: number, statusText: string, body: string, extra: Record<string, string> = {}): Omit<WebSimResponse, 'durationMs'> {
  return {
    status,
    statusText,
    headers: { ...BASE_HEADERS, 'content-type': 'text/html; charset=utf-8', ...extra, 'content-length': String(Buffer.byteLength(body)) },
    body,
    blocked: false,
  };
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export interface WebSimOutcome {
  response: Omit<WebSimResponse, 'durationMs'>;
  wafRule: WafRule | null;
  /** Fichier réellement servi (chemin virtuel), pour la validation des PoC. */
  servedPath: string | null;
  outOfScopeHost: string | null;
}

/** Cœur du simulateur : fonction pure, testable, sans effet de bord. */
export function simulateRequest(req: WebSimRequest, vfs: VirtualFs): WebSimOutcome {
  let target = req.target.trim();

  // Scope : on accepte une URL complète uniquement si elle vise l'origine autorisée.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) {
    const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)(.*)$/i.exec(target);
    const origin = m?.[1]?.toLowerCase() ?? '';
    if (origin !== ORIGIN) {
      return {
        response: { ...response(0, 'Hors scope', ''), headers: {}, blocked: true },
        wafRule: null,
        servedPath: null,
        outOfScopeHost: origin,
      };
    }
    target = m?.[2] || '/';
  }
  if (!target.startsWith('/')) target = `/${target}`;

  const rawLower = target.toLowerCase();
  const rule = WAF_RULES.find((r) => r.test(rawLower)) ?? null;
  if (rule) {
    const incident = createHash('sha1').update(target).digest('hex').slice(0, 10).toUpperCase();
    const body = `<!doctype html><html lang="fr"><body>
<h1>403 — Requête bloquée par ShieldGate</h1>
<p>Votre requête a été identifiée comme potentiellement malveillante.</p>
<p>Règle : ${rule.id} (${rule.description})<br>Incident : SG-${incident}</p>
</body></html>`;
    return {
      response: { ...response(403, 'Forbidden', body, { 'x-waf-incident': `SG-${incident}` }), blocked: true },
      wafRule: rule,
      servedPath: null,
      outOfScopeHost: null,
    };
  }

  if (req.method === 'POST') {
    return { response: response(405, 'Method Not Allowed', 'Méthode non autorisée', { allow: 'GET, HEAD' }), wafRule: null, servedPath: null, outOfScopeHost: null };
  }

  const qIndex = target.indexOf('?');
  const path = qIndex === -1 ? target : target.slice(0, qIndex);
  const query = qIndex === -1 ? '' : target.slice(qIndex + 1);
  const finish = (r: Omit<WebSimResponse, 'durationMs'>, servedPath: string | null = null): WebSimOutcome => ({
    response: req.method === 'HEAD' ? { ...r, body: '' } : r,
    wafRule: null,
    servedPath,
    outOfScopeHost: null,
  });

  if (path === '/' || path === '/index.html') return finish(response(200, 'OK', HOME_PAGE));
  if (path === '/robots.txt') return finish(response(200, 'OK', 'User-agent: *\nDisallow: /admin\n', { 'content-type': 'text/plain' }));
  if (path === '/admin') return finish(response(401, 'Unauthorized', 'Authentification requise', { 'www-authenticate': 'Basic realm="InvoiceHub admin"' }));
  if (path !== '/download') return finish(response(404, 'Not Found', 'Page introuvable'));

  // 1er décodage : celui du framework, sur chaque paramètre de la query string.
  let file: string | null = null;
  for (const pair of query.split('&')) {
    const [k, v = ''] = pair.split('=');
    if (k === 'file') file = safeDecode(v.replace(/\+/g, ' '));
  }
  if (file === null) return finish(response(400, 'Bad Request', 'Paramètre « file » manquant ou mal encodé'));

  // 2e décodage : le code « de compatibilité » de la version 2.3.1. C'est la faille (CWE-174).
  if (file.includes('%')) {
    const again = safeDecode(file);
    if (again === null) return finish(response(400, 'Bad Request', 'Nom de fichier mal encodé'));
    file = again;
  }

  const resolved = posix.normalize(posix.join(vfs.base_dir, file));
  const content = vfs.files[resolved];
  if (content === undefined) return finish(response(404, 'Not Found', 'Facture introuvable'));
  const type = resolved.endsWith('.pdf') ? 'application/pdf' : 'text/plain; charset=utf-8';
  return finish(response(200, 'OK', content, { 'content-type': type }), resolved);
}

const SECRETS_PATH = '/etc/app/secrets.conf';

/** InvoiceHub accessible à travers le proxy du cockpit (Phase 3) : même moteur que la Console Web. */
export function invoiceHubTarget(vfs: VirtualFs): HttpTarget {
  return {
    host: '10.10.20.9:8443',
    label: 'InvoiceHub (derrière ShieldGate)',
    baseUrl: ORIGIN,
    startPath: '/',
    roomSlug: ROOM_SLUG,
    handle(raw) {
      const method = raw.method === 'GET' || raw.method === 'POST' || raw.method === 'HEAD' ? raw.method : null;
      if (!method) return { response: httpResponse(405, 'Méthode non autorisée', [['Allow', 'GET, HEAD']]) };
      const outcome = simulateRequest({ method, target: raw.target, headers: Object.fromEntries(raw.headers), body: raw.body }, vfs);
      const headers = Object.entries(outcome.response.headers).filter(([k]) => k !== 'content-length') as [string, string][];
      const response = httpResponse(outcome.response.status, outcome.response.body, headers);
      response.statusText = outcome.response.statusText;
      const events = outcome.wafRule
        ? [
            {
              kind: 'waf_block' as const,
              severity: 'info' as const,
              source: 'shieldgate',
              detail: { rule: outcome.wafRule.id, target: raw.target.slice(0, 300) },
              lessonMd: `Bloqué par ${outcome.wafRule.id} : ${outcome.wafRule.description}.`,
            },
          ]
        : [];
      return { response, events };
    },
  };
}

export function createWebWafSimulator(contentDir: string): Simulator {
  const vfs = loadVirtualFs(contentDir);
  return {
    id: 'web-waf',
    roomSlug: ROOM_SLUG,
    httpTargets: [invoiceHubTarget(vfs)],
    validators: {
      // « Pas d'exploit prouvé, pas de rapport » : la PoC soumise est rejouée telle quelle.
      'poc-secrets': (answer) =>
        simulateRequest({ method: 'GET', target: answer, headers: {}, body: '' }, vfs).servedPath === SECRETS_PATH,
    },
    register(app: FastifyInstance, ctx: AppContext) {
      app.post('/sim/web-waf/request', async (request) => {
        const req = webSimRequestBody.parse(request.body);
        const room = getRoomBySlug(ctx, ROOM_SLUG);
        const started = performance.now();
        const outcome = simulateRequest(req, vfs);
        if (outcome.outOfScopeHost) {
          recordEvent(ctx, {
            roomId: room.id,
            kind: 'scope_violation',
            severity: 'critical',
            source: 'web-console',
            detail: { host: outcome.outOfScopeHost },
            lessonMd:
              "Requête refusée : cet hôte n'est pas dans le périmètre autorisé. En mission réelle, toute sortie de scope doit être signalée immédiatement au client.",
          });
        } else if (outcome.wafRule) {
          recordEvent(ctx, {
            roomId: room.id,
            kind: 'waf_block',
            severity: 'info',
            source: 'shieldgate',
            detail: { rule: outcome.wafRule.id, target: req.target.slice(0, 300) },
            lessonMd: `Bloqué par ${outcome.wafRule.id} : ${outcome.wafRule.description}. Observe ce que la règle inspecte (la requête brute) et ce que l'application interprète.`,
          });
        }
        // Latence réaliste et légèrement variable.
        const durationMs = Math.round(performance.now() - started + 18 + (req.target.length % 23));
        const result: WebSimResponse = { ...outcome.response, durationMs };
        return result;
      });
    },
  };
}
