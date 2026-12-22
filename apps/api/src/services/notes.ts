import { and, eq, isNull } from 'drizzle-orm';
import { notes, rooms } from '@mjh/db';
import type { NoteView } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { getRoomBySlug } from './progress.ts';

/**
 * Une note Markdown par room (carnet de mission) + un carnet global (roomSlug = null).
 * Volontairement simple pour la Phase 1 : upsert de la note unique du contexte.
 */
export function getNote(ctx: AppContext, roomSlug: string | null): NoteView {
  const roomId = roomSlug ? getRoomBySlug(ctx, roomSlug).id : null;
  const row = ctx.db
    .select()
    .from(notes)
    .where(
      and(eq(notes.profileId, ctx.profileId), roomId === null ? isNull(notes.roomId) : eq(notes.roomId, roomId)),
    )
    .get();
  return row
    ? { id: row.id, roomSlug, title: row.title, bodyMd: row.bodyMd, updatedAt: row.updatedAt }
    : { id: 0, roomSlug, title: '', bodyMd: '', updatedAt: '' };
}

export function saveNote(ctx: AppContext, roomSlug: string | null, title: string, bodyMd: string): NoteView {
  const roomId = roomSlug ? getRoomBySlug(ctx, roomSlug).id : null;
  const updatedAt = ctx.clock().toISOString();
  const existing = getNote(ctx, roomSlug);
  if (existing.id) {
    ctx.db.update(notes).set({ title, bodyMd, updatedAt }).where(eq(notes.id, existing.id)).run();
    return { ...existing, title, bodyMd, updatedAt };
  }
  const id = ctx.db
    .insert(notes)
    .values({ profileId: ctx.profileId, roomId, title, bodyMd, updatedAt })
    .returning({ id: notes.id })
    .get().id;
  return { id, roomSlug, title, bodyMd, updatedAt };
}

/** Toutes les notes (carnet global + carnets de room), pour la page Notes. */
export function listNotes(ctx: AppContext): NoteView[] {
  return ctx.db
    .select({ n: notes, slug: rooms.slug })
    .from(notes)
    .leftJoin(rooms, eq(rooms.id, notes.roomId))
    .where(eq(notes.profileId, ctx.profileId))
    .all()
    .map(({ n, slug }) => ({ id: n.id, roomSlug: slug, title: n.title, bodyMd: n.bodyMd, updatedAt: n.updatedAt }));
}
