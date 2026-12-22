/**
 * Requêtes HTTP « brutes » (format texte HTTP/1.1, comme dans un proxy d'interception) :
 * analyse, sérialisation et gabarits Intruder à marqueurs §…§. Pur, partagé API / cockpit.
 */

export interface RawHttpRequest {
  method: string;
  /** Cible telle qu'écrite (chemin + query), sans aucun décodage. */
  target: string;
  version: string;
  /** En-têtes dans l'ordre, noms conservés tels quels (doublons autorisés). */
  headers: [string, string][];
  body: string;
}

export class RawHttpError extends Error {}

const METHOD_RE = /^[A-Z]{3,10}$/;
const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** Analyse une requête brute. Tolère les fins de ligne \n ou \r\n. */
export function parseRawRequest(raw: string): RawHttpRequest {
  const text = raw.replace(/\r\n/g, '\n').replace(/^\n+/, '');
  const sep = text.indexOf('\n\n');
  const head = sep === -1 ? text.replace(/\n+$/, '') : text.slice(0, sep);
  const body = sep === -1 ? '' : text.slice(sep + 2);
  const [requestLine = '', ...headerLines] = head.split('\n');
  const parts = requestLine.trim().split(/\s+/);
  if (parts.length < 2 || parts.length > 3) {
    throw new RawHttpError('Ligne de requête invalide : attendu « MÉTHODE /chemin HTTP/1.1 ».');
  }
  const [method = '', target = '', version = 'HTTP/1.1'] = parts;
  if (!METHOD_RE.test(method)) throw new RawHttpError(`Méthode HTTP invalide : « ${method} ».`);
  if (!/^HTTP\/\d(\.\d)?$/.test(version))
    throw new RawHttpError(`Version HTTP invalide : « ${version} ».`);
  const headers: [string, string][] = [];
  for (const line of headerLines) {
    if (line.trim() === '') continue;
    const idx = line.indexOf(':');
    if (idx <= 0) throw new RawHttpError(`En-tête invalide : « ${line.slice(0, 80)} ».`);
    const name = line.slice(0, idx).trim();
    if (!HEADER_NAME_RE.test(name)) throw new RawHttpError(`Nom d'en-tête invalide : « ${name} ».`);
    headers.push([name, line.slice(idx + 1).trim()]);
  }
  return { method, target, version, headers, body };
}

export function serializeRawRequest(req: RawHttpRequest): string {
  const lines = [
    `${req.method} ${req.target} ${req.version}`,
    ...req.headers.map(([k, v]) => `${k}: ${v}`),
  ];
  return `${lines.join('\n')}\n\n${req.body}`;
}

export function getHeader(headers: [string, string][], name: string): string | undefined {
  const lower = name.toLowerCase();
  return headers.find(([k]) => k.toLowerCase() === lower)?.[1];
}

export function setHeader(
  headers: [string, string][],
  name: string,
  value: string,
): [string, string][] {
  const lower = name.toLowerCase();
  let found = false;
  const next = headers.map(([k, v]): [string, string] => {
    if (k.toLowerCase() !== lower) return [k, v];
    found = true;
    return [k, value];
  });
  if (!found) next.push([name, value]);
  return next;
}

/** Met à jour Content-Length d'après le corps (comme l'option « Update Content-Length » des proxys). */
export function withContentLength(req: RawHttpRequest): RawHttpRequest {
  if (req.body === '' && getHeader(req.headers, 'content-length') === undefined) return req;
  const length = new TextEncoder().encode(req.body).length;
  return { ...req, headers: setHeader(req.headers, 'Content-Length', String(length)) };
}

/** Analyse les cookies d'un en-tête Cookie. */
export function parseCookieHeader(value: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (value ?? '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

/** Analyse un corps application/x-www-form-urlencoded (valeurs décodées une fois). */
export function parseFormBody(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of body.split('&')) {
    if (!pair) continue;
    const idx = pair.indexOf('=');
    const k = idx === -1 ? pair : pair.slice(0, idx);
    const v = idx === -1 ? '' : pair.slice(idx + 1);
    try {
      out[decodeURIComponent(k.replace(/\+/g, ' '))] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      out[k] = v;
    }
  }
  return out;
}

/* ---------- Intruder : gabarits à marqueurs §…§ ---------- */

export const INTRUDER_MARKER = '§';

/** Découpe un gabarit en segments fixes et positions : « a§x§b » → fixes [a, b], défauts [x]. */
export function parseIntruderTemplate(template: string): { fixed: string[]; defaults: string[] } {
  const pieces = template.split(INTRUDER_MARKER);
  if (pieces.length % 2 === 0)
    throw new RawHttpError(
      'Marqueurs § non appariés : chaque position doit être encadrée par deux §.',
    );
  const fixed: string[] = [];
  const defaults: string[] = [];
  pieces.forEach((p, i) => (i % 2 === 0 ? fixed : defaults).push(p));
  return { fixed, defaults };
}

export type IntruderMode = 'sniper' | 'battering_ram';

export interface IntruderAttempt {
  /** Index de la position attaquée (sniper) ou -1 (toutes les positions, bélier). */
  position: number;
  payload: string;
  request: string;
}

/**
 * Génère les requêtes d'une attaque :
 * - « sniper » : chaque charge est placée dans une position à la fois (les autres gardent leur valeur par défaut) ;
 * - « bélier » (battering ram) : la même charge est placée dans toutes les positions.
 */
export function expandIntruder(
  template: string,
  payloads: string[],
  mode: IntruderMode,
): IntruderAttempt[] {
  const { fixed, defaults } = parseIntruderTemplate(template);
  if (defaults.length === 0)
    throw new RawHttpError(
      'Aucune position : encadre la valeur à faire varier avec des § (ex. /orders/§1042§).',
    );
  const build = (values: string[]) =>
    fixed.map((f, i) => f + (i < values.length ? values[i] : '')).join('');
  const attempts: IntruderAttempt[] = [];
  if (mode === 'battering_ram') {
    for (const p of payloads)
      attempts.push({ position: -1, payload: p, request: build(defaults.map(() => p)) });
    return attempts;
  }
  defaults.forEach((_, pos) => {
    for (const p of payloads) {
      const values = [...defaults];
      values[pos] = p;
      attempts.push({ position: pos, payload: p, request: build(values) });
    }
  });
  return attempts;
}

/** Charges numériques « de … à … par pas ». */
export function numberPayloads(from: number, to: number, step = 1, padTo = 0): string[] {
  if (!Number.isInteger(from) || !Number.isInteger(to) || !Number.isInteger(step) || step <= 0) {
    throw new RawHttpError('Plage numérique invalide (entiers, pas > 0).');
  }
  const out: string[] = [];
  const dir = from <= to ? 1 : -1;
  for (let n = from; dir > 0 ? n <= to : n >= to; n += step * dir) {
    out.push(String(n).padStart(padTo, '0'));
    if (out.length > 10_000) break;
  }
  return out;
}
