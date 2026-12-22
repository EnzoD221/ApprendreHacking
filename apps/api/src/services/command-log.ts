import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { commandLog, rooms } from '@mjh/db';
import type { CommandLogView, CommandStatView } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { MAX_COMMAND_LENGTH, programOf } from './command-marker.ts';

/** Nombre maximal de commandes conservées (les plus anciennes sont purgées). */
export const COMMAND_LOG_LIMIT = 5000;

export interface NewCommand {
  roomId: number | null;
  sessionId: string;
  command: string;
  exitCode: number | null;
}

export function logCommand(ctx: AppContext, c: NewCommand): CommandLogView {
  const command = c.command.slice(0, MAX_COMMAND_LENGTH);
  const program = programOf(command);
  const createdAt = ctx.clock().toISOString();
  const row = ctx.db
    .insert(commandLog)
    .values({ profileId: ctx.profileId, roomId: c.roomId, sessionId: c.sessionId, command, program, exitCode: c.exitCode, createdAt })
    .returning({ id: commandLog.id })
    .get();

  // Purge glissante : on garde les COMMAND_LOG_LIMIT dernières lignes du profil.
  if (row.id % 100 === 0) {
    const cutoff = ctx.db
      .select({ id: commandLog.id })
      .from(commandLog)
      .where(eq(commandLog.profileId, ctx.profileId))
      .orderBy(desc(commandLog.id))
      .limit(1)
      .offset(COMMAND_LOG_LIMIT)
      .get();
    if (cutoff) ctx.db.delete(commandLog).where(and(eq(commandLog.profileId, ctx.profileId), lt(commandLog.id, cutoff.id + 1))).run();
  }

  const slug = c.roomId ? (ctx.db.select({ slug: rooms.slug }).from(rooms).where(eq(rooms.id, c.roomId)).get()?.slug ?? null) : null;
  return { id: row.id, roomSlug: slug, command, program, exitCode: c.exitCode, createdAt };
}

export function listCommands(ctx: AppContext, opts: { roomId?: number | null; limit: number }): CommandLogView[] {
  const where = opts.roomId
    ? and(eq(commandLog.profileId, ctx.profileId), eq(commandLog.roomId, opts.roomId))
    : eq(commandLog.profileId, ctx.profileId);
  return ctx.db
    .select({ c: commandLog, slug: rooms.slug })
    .from(commandLog)
    .leftJoin(rooms, eq(rooms.id, commandLog.roomId))
    .where(where)
    .orderBy(desc(commandLog.id))
    .limit(opts.limit)
    .all()
    .map(({ c, slug }) => ({
      id: c.id,
      roomSlug: slug,
      command: c.command,
      program: c.program,
      exitCode: c.exitCode,
      createdAt: c.createdAt,
    }));
}

export function commandStats(ctx: AppContext): CommandStatView[] {
  return ctx.db
    .select({
      program: commandLog.program,
      count: sql<number>`count(*)`,
      lastUsedAt: sql<string>`max(${commandLog.createdAt})`,
    })
    .from(commandLog)
    .where(eq(commandLog.profileId, ctx.profileId))
    .groupBy(commandLog.program)
    .orderBy(desc(sql`count(*)`), commandLog.program)
    .all();
}

export function clearCommands(ctx: AppContext): number {
  const deleted = ctx.db.delete(commandLog).where(eq(commandLog.profileId, ctx.profileId)).returning({ id: commandLog.id }).all();
  return deleted.length;
}
