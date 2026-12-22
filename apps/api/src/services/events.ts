import { and, desc, eq } from 'drizzle-orm';
import { rooms, troubleshootingEvents } from '@mjh/db';
import type { EventKind, EventSeverity, EventView } from '@mjh/shared';
import type { AppContext } from '../context.ts';

export interface NewEvent {
  roomId: number;
  taskId?: number | null;
  kind: EventKind;
  severity: EventSeverity;
  source: string;
  detail?: Record<string, unknown>;
  lessonMd?: string | null;
}

export function recordEvent(ctx: AppContext, e: NewEvent): void {
  ctx.db
    .insert(troubleshootingEvents)
    .values({
      profileId: ctx.profileId,
      roomId: e.roomId,
      taskId: e.taskId ?? null,
      kind: e.kind,
      severity: e.severity,
      source: e.source,
      detailJson: JSON.stringify(e.detail ?? {}),
      lessonMd: e.lessonMd ?? null,
      createdAt: ctx.clock().toISOString(),
    })
    .run();
}

export function listEvents(ctx: AppContext, opts: { roomId?: number; limit: number }): EventView[] {
  const where = opts.roomId
    ? and(eq(troubleshootingEvents.profileId, ctx.profileId), eq(troubleshootingEvents.roomId, opts.roomId))
    : eq(troubleshootingEvents.profileId, ctx.profileId);
  return ctx.db
    .select({ e: troubleshootingEvents, slug: rooms.slug })
    .from(troubleshootingEvents)
    .innerJoin(rooms, eq(rooms.id, troubleshootingEvents.roomId))
    .where(where)
    .orderBy(desc(troubleshootingEvents.id))
    .limit(opts.limit)
    .all()
    .map(({ e, slug }) => ({
      id: e.id,
      roomSlug: slug,
      kind: e.kind as EventKind,
      severity: e.severity as EventSeverity,
      source: e.source,
      lessonMd: e.lessonMd,
      detail: JSON.parse(e.detailJson) as Record<string, unknown>,
      resolved: e.resolved,
      createdAt: e.createdAt,
    }));
}

/** Marque comme compris les obstacles d'une tâche (ou de toute la room) une fois l'objectif atteint. */
export function resolveEvents(ctx: AppContext, roomId: number, taskId: number | null): void {
  const cond = taskId
    ? and(
        eq(troubleshootingEvents.profileId, ctx.profileId),
        eq(troubleshootingEvents.roomId, roomId),
        eq(troubleshootingEvents.taskId, taskId),
      )
    : and(eq(troubleshootingEvents.profileId, ctx.profileId), eq(troubleshootingEvents.roomId, roomId));
  ctx.db.update(troubleshootingEvents).set({ resolved: true }).where(cond).run();
}
