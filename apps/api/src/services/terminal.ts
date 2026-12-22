import { randomBytes, randomUUID } from 'node:crypto';
import type { Duplex } from 'node:stream';
import {
  scopeSchema,
  terminalClientMessage,
  type TerminalServerMessage,
  type TerminalStatus,
} from '@mjh/shared';
import { rooms } from '@mjh/db';
import { eq } from 'drizzle-orm';
import type { AppContext } from '../context.ts';
import { HttpError } from '../errors.ts';
import { createCommandMarkerParser } from './command-marker.ts';
import { logCommand } from './command-log.ts';
import { dockerHelp, type DockerApi } from './docker.ts';
import { recordEvent } from './events.ts';
import type { LabCommand } from './lab-obstacles.ts';
import { findScopeViolations } from './scope-check.ts';

/** Labels exigés sur le conteneur : l'API ne pilote QUE l'AttackBox créée par MonJeuHack. */
export const MANAGED_LABEL = 'monjeuhack.managed';
export const ROLE_LABEL = 'monjeuhack.role';

export const MAX_SESSIONS = 3;
const TICKET_TTL_MS = 30_000;
const IDLE_TIMEOUT_MS = 30 * 60_000;
/** Sortie conservée entre deux commandes pour reconnaître un obstacle de lab. */
const OUTPUT_TAIL = 16_384;

/** Interface minimale du WebSocket côté serveur (celui de `ws`), pour rester testable. */
export interface TerminalSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: 'message', fn: (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => void): unknown;
  on(event: 'close', fn: () => void): unknown;
  readonly readyState: number;
}

interface Ticket {
  roomId: number | null;
  cols: number;
  rows: number;
  expiresAt: number;
}

const SCOPE_LESSON =
  "La commande vise une cible **hors périmètre**. En mission réelle, toucher un hôte non autorisé engage ta responsabilité " +
  "(et celle de ton employeur) : relis le scope avant chaque scan, et préfère lister les cibles une par une plutôt qu'une plage entière.";

export class TerminalService {
  private readonly tickets = new Map<string, Ticket>();
  private active = 0;
  /** Observateur des labs (Phase 5) : renvoie le titre de l'obstacle rencontré, ou null. */
  labObserver: ((roomSlug: string, cmd: LabCommand) => Promise<string | null>) | null = null;

  constructor(
    private readonly ctx: AppContext,
    readonly docker: DockerApi,
  ) {}

  get activeSessions(): number {
    return this.active;
  }

  async status(): Promise<TerminalStatus> {
    const container = this.ctx.config.attackboxContainer;
    const base = { container, activeSessions: this.active, maxSessions: MAX_SESSIONS };
    const health = await this.docker.health();
    if (health !== 'ok') {
      return { ...base, docker: 'unavailable', attackbox: 'unknown', message: dockerHelp(health, this.ctx.config.inContainer) };
    }
    let info;
    try {
      info = await this.docker.inspectContainer(container);
    } catch (err) {
      return { ...base, docker: 'ok', attackbox: 'unknown', message: `Docker a répondu une erreur : ${(err as Error).message}` };
    }
    if (!info) {
      return { ...base, docker: 'ok', attackbox: 'missing', message: "L'AttackBox n'existe pas encore : lance « pnpm lab:up » (premier build : quelques minutes)." };
    }
    if (info.labels[MANAGED_LABEL] !== 'true' || info.labels[ROLE_LABEL] !== 'attackbox') {
      return {
        ...base,
        docker: 'ok',
        attackbox: 'foreign',
        message: `Le conteneur « ${container} » n'a pas été créé par MonJeuHack (labels absents) : il ne sera pas piloté.`,
      };
    }
    if (!info.running) {
      return { ...base, docker: 'ok', attackbox: 'stopped', message: "L'AttackBox est arrêtée : démarre-la (bouton ou « pnpm lab:up »)." };
    }
    return { ...base, docker: 'ok', attackbox: 'running', message: 'AttackBox prête.' };
  }

  async startAttackbox(): Promise<TerminalStatus> {
    const s = await this.status();
    if (s.attackbox === 'stopped') await this.docker.startContainer(this.ctx.config.attackboxContainer);
    else if (s.attackbox !== 'running') throw new HttpError(409, 'attackbox_unavailable', s.message);
    return this.status();
  }

  async createTicket(roomSlug: string | null, cols: number, rows: number): Promise<string> {
    let roomId: number | null = null;
    if (roomSlug) {
      const room = this.ctx.db.select({ id: rooms.id }).from(rooms).where(eq(rooms.slug, roomSlug)).get();
      if (!room) throw new HttpError(404, 'not_found', `Room « ${roomSlug} » introuvable`);
      roomId = room.id;
    }
    const s = await this.status();
    if (s.attackbox !== 'running') throw new HttpError(409, 'attackbox_unavailable', s.message);
    if (this.active >= MAX_SESSIONS) {
      throw new HttpError(429, 'too_many_sessions', `Maximum ${MAX_SESSIONS} terminaux ouverts en même temps : ferme un onglet.`);
    }
    this.pruneTickets();
    const ticket = randomBytes(24).toString('base64url');
    this.tickets.set(ticket, { roomId, cols, rows, expiresAt: Date.now() + TICKET_TTL_MS });
    return ticket;
  }

  private pruneTickets(): void {
    const now = Date.now();
    for (const [k, t] of this.tickets) if (t.expiresAt < now) this.tickets.delete(k);
  }

  /** Ticket à usage unique : il est supprimé dès sa première présentation. */
  consumeTicket(ticket: string): Ticket | null {
    const t = this.tickets.get(ticket);
    this.tickets.delete(ticket);
    if (!t || t.expiresAt < Date.now()) return null;
    return t;
  }

  /** Relie un WebSocket à un `docker exec` interactif dans l'AttackBox. */
  async attach(socket: TerminalSocket, ticketValue: string): Promise<void> {
    const send = (m: TerminalServerMessage) => {
      if (socket.readyState === 1) socket.send(JSON.stringify(m));
    };
    const ticket = this.consumeTicket(ticketValue);
    if (!ticket) {
      send({ type: 'error', message: 'Ticket de session invalide ou expiré : reconnecte le terminal.' });
      socket.close(4401, 'ticket');
      return;
    }
    if (this.active >= MAX_SESSIONS) {
      send({ type: 'error', message: 'Trop de terminaux ouverts.' });
      socket.close(4429, 'sessions');
      return;
    }

    this.active++;
    const sessionId = randomUUID();
    let stream: Duplex | null = null;
    let closed = false;
    let idle: NodeJS.Timeout | undefined;

    const cleanup = (reason: string) => {
      if (closed) return;
      closed = true;
      this.active--;
      clearTimeout(idle);
      stream?.destroy();
      send({ type: 'exit', reason });
      socket.close(1000, 'fin');
    };
    const touch = () => {
      clearTimeout(idle);
      idle = setTimeout(() => cleanup('Session fermée après 30 min sans activité.'), IDLE_TIMEOUT_MS);
      idle.unref?.();
    };

    socket.on('close', () => cleanup('Navigateur déconnecté.'));

    // Messages reçus avant que l'exec soit prêt : mis en file.
    const queue: string[] = [];
    let execId = '';
    let roomSlug = '';
    let tail = '';
    socket.on('message', (raw, isBinary) => {
      if (isBinary) return;
      let msg;
      try {
        msg = terminalClientMessage.parse(JSON.parse(raw.toString()));
      } catch {
        send({ type: 'error', message: 'Message invalide.' });
        return;
      }
      touch();
      if (msg.type === 'ping') send({ type: 'pong' });
      else if (msg.type === 'input') {
        if (stream) stream.write(msg.data);
        else queue.push(msg.data);
      } else if (msg.type === 'resize' && execId) {
        this.docker.resizeExec(execId, msg.cols, msg.rows).catch(() => undefined);
      }
    });

    try {
      const info = await this.docker.inspectContainer(this.ctx.config.attackboxContainer);
      if (!info?.running || info.labels[MANAGED_LABEL] !== 'true') throw new Error("L'AttackBox n'est pas démarrée.");
      roomSlug = ticket.roomId
        ? (this.ctx.db.select({ slug: rooms.slug }).from(rooms).where(eq(rooms.id, ticket.roomId)).get()?.slug ?? '')
        : '';
      execId = await this.docker.createExec(info.id, {
        cmd: ['/bin/bash', '-i'],
        user: 'operator',
        workingDir: '/home/operator',
        env: ['TERM=xterm-256color', 'COLORTERM=truecolor', `COLUMNS=${ticket.cols}`, `LINES=${ticket.rows}`, `MJH_ROOM=${roomSlug}`],
      });
      if (closed) return;
      stream = await this.docker.startExec(execId);
      if (closed) {
        stream.destroy();
        return;
      }
      await this.docker.resizeExec(execId, ticket.cols, ticket.rows).catch(() => undefined);
    } catch (err) {
      send({ type: 'error', message: `Impossible d'ouvrir le shell : ${(err as Error).message}` });
      cleanup('Erreur Docker.');
      return;
    }

    const scope = ticket.roomId ? this.roomScope(ticket.roomId) : null;
    const parser = createCommandMarkerParser();
    const decoder = new TextDecoder('utf-8');
    send({ type: 'ready', sessionId });
    touch();

    stream.on('data', (chunk: Buffer) => {
      for (const part of parser.feed(decoder.decode(chunk, { stream: true })).parts) {
        if (part.kind === 'output') {
          send({ type: 'output', data: part.data });
          tail = (tail + part.data).slice(-OUTPUT_TAIL);
          continue;
        }
        const c = part.command;
        const violations = scope ? findScopeViolations(c.command, scope) : [];
        try {
          logCommand(this.ctx, { roomId: ticket.roomId, sessionId, command: c.command, exitCode: c.exitCode });
          if (violations.length && ticket.roomId) {
            recordEvent(this.ctx, {
              roomId: ticket.roomId,
              kind: 'scope_violation',
              severity: 'critical',
              source: 'terminal',
              detail: { command: c.command, targets: violations },
              lessonMd: SCOPE_LESSON,
            });
          }
        } catch {
          /* le journal ne doit jamais casser le terminal */
        }
        send({ type: 'command', command: c.command, exitCode: c.exitCode, scopeViolation: violations.length > 0 });
        const output = tail;
        tail = '';
        if (roomSlug && this.labObserver) {
          this.labObserver(roomSlug, { command: c.command, exitCode: c.exitCode, output })
            .then((title) => title && send({ type: 'obstacle', title }))
            .catch(() => undefined); // Docker a pu s'arrêter : le terminal continue
        }
      }
    });
    stream.on('end', () => {
      const rest = parser.flush();
      if (rest) send({ type: 'output', data: rest });
      cleanup('Shell terminé (exit).');
    });
    stream.on('error', () => cleanup('Flux Docker interrompu.'));
    for (const data of queue.splice(0)) stream.write(data);
  }

  private roomScope(roomId: number) {
    const row = this.ctx.db.select({ scopeJson: rooms.scopeJson }).from(rooms).where(eq(rooms.id, roomId)).get();
    return row ? scopeSchema.parse(JSON.parse(row.scopeJson)) : null;
  }
}
