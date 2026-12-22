import type { EventKind, EventSeverity, RawHttpRequest } from '@mjh/shared';

/**
 * Cible HTTP simulée, joignable à travers le proxy du cockpit (navigateur intégré, Repeater, Intruder).
 * Tout reste EN MÉMOIRE : la « requête » est un texte analysé par l'API, jamais émise sur le réseau.
 */
export interface TargetResponse {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
}

export interface TargetEvent {
  kind: EventKind;
  severity: EventSeverity;
  source: string;
  detail: Record<string, unknown>;
  lessonMd: string;
}

export interface HttpTarget {
  /** Valeur exacte de l'en-tête Host (avec le port s'il n'est pas standard). */
  host: string;
  label: string;
  baseUrl: string;
  startPath: string;
  roomSlug: string;
  handle(req: RawHttpRequest): { response: TargetResponse; events?: TargetEvent[] };
}

const REASONS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  302: 'Found',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  422: 'Unprocessable Entity',
  500: 'Internal Server Error',
};

export function httpResponse(
  status: number,
  body: string,
  headers: [string, string][] = [],
): TargetResponse {
  const all: [string, string][] = [...headers];
  if (!all.some(([k]) => k.toLowerCase() === 'content-type'))
    all.push(['Content-Type', 'text/html; charset=utf-8']);
  all.push(['Content-Length', String(Buffer.byteLength(body))]);
  return { status, statusText: REASONS[status] ?? '', headers: all, body };
}

export function jsonResponse(
  status: number,
  data: unknown,
  headers: [string, string][] = [],
): TargetResponse {
  return httpResponse(status, `${JSON.stringify(data, null, 2)}\n`, [
    ['Content-Type', 'application/json; charset=utf-8'],
    ...headers,
  ]);
}

/** Échappe une valeur insérée dans le HTML d'une page simulée. */
export function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
