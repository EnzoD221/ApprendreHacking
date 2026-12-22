/**
 * Extraction des commandes tapées dans le terminal, sans keylogger.
 *
 * Le shell de l'AttackBox (labs/attackbox/mjh-hook.sh) émet, à chaque nouveau prompt, une séquence
 * OSC invisible :  ESC ] 6973 ; <code_retour> ; <commande_en_base64> BEL
 * Ce module la retire du flux envoyé au navigateur et la convertit en événement « commande ».
 * Le flux arrive par morceaux arbitraires : une séquence coupée en deux est gardée en attente.
 */

export const MARKER_PREFIX = '\x1b]6973;';
const BEL = '\x07';
/** Au-delà, un « marqueur » sans fin est considéré comme du texte ordinaire. */
const MAX_PENDING = 16_384;
export const MAX_COMMAND_LENGTH = 2000;

export interface ParsedCommand {
  command: string;
  exitCode: number | null;
}

export type ParsePart = { kind: 'output'; data: string } | { kind: 'command'; command: ParsedCommand };

export interface ParseResult {
  output: string;
  commands: ParsedCommand[];
  /** Sortie et commandes dans l'ordre du flux (la commande précède le prompt suivant). */
  parts: ParsePart[];
}

function decodeMarker(body: string): ParsedCommand | null {
  const sep = body.indexOf(';');
  if (sep < 0) return null;
  const code = body.slice(0, sep);
  const b64 = body.slice(sep + 1);
  if (!/^[A-Za-z0-9+/=]*$/.test(b64)) return null;
  const command = Buffer.from(b64, 'base64').toString('utf8').replace(/\s+$/, '');
  if (!command.trim()) return null;
  const exit = /^\d{1,3}$/.test(code) ? Number(code) : null;
  return { command: command.slice(0, MAX_COMMAND_LENGTH), exitCode: exit };
}

/** Longueur du plus long suffixe de `text` qui est un début de MARKER_PREFIX. */
function partialPrefixLength(text: string): number {
  const max = Math.min(text.length, MARKER_PREFIX.length - 1);
  for (let n = max; n > 0; n--) {
    if (MARKER_PREFIX.startsWith(text.slice(-n))) return n;
  }
  return 0;
}

export function createCommandMarkerParser(): { feed(chunk: string): ParseResult; flush(): string } {
  let pending = '';

  return {
    feed(chunk: string): ParseResult {
      let text = pending + chunk;
      pending = '';
      let output = '';
      const commands: ParsedCommand[] = [];
      const parts: ParsePart[] = [];
      const emit = (data: string) => {
        if (!data) return;
        output += data;
        const last = parts.at(-1);
        if (last?.kind === 'output') last.data += data;
        else parts.push({ kind: 'output', data });
      };

      for (;;) {
        const start = text.indexOf(MARKER_PREFIX);
        if (start < 0) {
          const keep = partialPrefixLength(text);
          emit(text.slice(0, text.length - keep));
          pending = text.slice(text.length - keep);
          break;
        }
        emit(text.slice(0, start));
        const end = text.indexOf(BEL, start + MARKER_PREFIX.length);
        if (end < 0) {
          const rest = text.slice(start);
          if (rest.length > MAX_PENDING) emit(rest);
          else pending = rest;
          break;
        }
        const parsed = decodeMarker(text.slice(start + MARKER_PREFIX.length, end));
        if (parsed) {
          commands.push(parsed);
          parts.push({ kind: 'command', command: parsed });
        }
        text = text.slice(end + 1);
      }
      return { output, commands, parts };
    },
    flush(): string {
      const rest = pending;
      pending = '';
      return rest;
    },
  };
}

/**
 * Binaire « principal » d'une commande : ignore les affectations VAR=x et les préfixes
 * sudo / time / env / nohup / exec, ainsi que le chemin (/usr/bin/nmap → nmap).
 */
export function programOf(command: string): string {
  const tokens = command.trim().split(/\s+/);
  const skip = new Set(['sudo', 'time', 'env', 'nohup', 'exec', 'command', 'builtin']);
  for (const token of tokens) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue;
    if (skip.has(token)) continue;
    if (token.startsWith('-')) continue; // options de sudo/env
    const name = token.split('/').pop() ?? token;
    const clean = name.replace(/[^A-Za-z0-9._+-]/g, '').toLowerCase();
    if (clean) return clean.slice(0, 100);
  }
  return '?';
}
