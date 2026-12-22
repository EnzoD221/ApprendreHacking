import { join } from 'node:path';
import { and, eq, notInArray } from 'drizzle-orm';
import { flags, rooms, tasks, type Db } from '@mjh/db';
import { ContentError, loadAllRooms, loadCheatsheets, type LoadedRoom } from './load.ts';

export interface SyncReport {
  created: string[];
  updated: string[];
  unchanged: string[];
  unpublished: string[];
  removedTasks: string[];
}

function upsertRoom(db: Db, room: LoadedRoom, report: SyncReport): void {
  const { spec } = room;
  const existing = db.select().from(rooms).where(eq(rooms.slug, spec.slug)).get();
  if (existing && existing.contentHash === room.contentHash && existing.isPublished) {
    report.unchanged.push(spec.slug);
    return;
  }

  const values = {
    slug: spec.slug,
    title: spec.title,
    summary: spec.summary,
    domain: spec.domain,
    mode: spec.mode,
    difficulty: spec.difficulty,
    estimatedMin: spec.estimated_min,
    briefMd: room.briefMd,
    scopeJson: JSON.stringify(spec.scope),
    toolsJson: JSON.stringify(spec.tools),
    tagsJson: JSON.stringify(spec.tags),
    cheatsheetsJson: JSON.stringify(spec.cheatsheets),
    datasetsJson: JSON.stringify(spec.datasets),
    simulator: spec.simulator ?? null,
    labSpecJson: spec.lab ? JSON.stringify(spec.lab) : null,
    contentHash: room.contentHash,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  };

  let roomId: number;
  if (existing) {
    db.update(rooms).set(values).where(eq(rooms.id, existing.id)).run();
    roomId = existing.id;
    report.updated.push(spec.slug);
  } else {
    roomId = db.insert(rooms).values(values).returning({ id: rooms.id }).get().id;
    report.created.push(spec.slug);
  }

  // Les tâches sont mises à jour par clé stable : la progression du joueur est conservée.
  const keys = room.tasks.map((t) => t.spec.key);
  const removed = db
    .select({ key: tasks.key })
    .from(tasks)
    .where(and(eq(tasks.roomId, roomId), notInArray(tasks.key, keys)))
    .all();
  for (const r of removed) report.removedTasks.push(`${spec.slug}/${r.key}`);
  db.delete(tasks).where(and(eq(tasks.roomId, roomId), notInArray(tasks.key, keys))).run();

  room.tasks.forEach((t, index) => {
    const taskValues = {
      roomId,
      position: index + 1,
      key: t.spec.key,
      title: t.spec.title,
      bodyMd: t.bodyMd,
      whyMd: t.whyMd,
      solutionMd: t.solutionMd,
      answerType: t.spec.answer_type,
      answerPlaceholder: t.spec.answer_placeholder ?? null,
      xp: t.spec.xp,
      hintsJson: JSON.stringify(t.spec.hints),
      reviewJson: t.spec.review ? JSON.stringify(t.spec.review) : null,
    };
    const taskId = db
      .insert(tasks)
      .values(taskValues)
      .onConflictDoUpdate({ target: [tasks.roomId, tasks.key], set: taskValues })
      .returning({ id: tasks.id })
      .get().id;

    db.delete(flags).where(eq(flags.taskId, taskId)).run();
    for (const f of t.spec.flags) {
      db.insert(flags)
        .values({
          taskId,
          kind: f.kind,
          valueHash: f.kind === 'static' ? f.hash : null,
          salt: f.kind === 'static' ? f.salt : null,
          pattern: f.kind === 'regex' ? f.pattern : f.kind === 'dynamic' ? f.validator : null,
          normalize: f.normalize,
          isDecoy: f.decoy,
          decoyFeedback: f.decoy_feedback ?? null,
        })
        .run();
    }
  });
}

/** Vérifie que chaque room ne référence que des cheat-sheets existantes. */
export function checkCheatsheetRefs(loaded: LoadedRoom[], ids: string[]): void {
  const known = new Set(ids);
  for (const room of loaded) {
    const missing = room.spec.cheatsheets.filter((id) => !known.has(id));
    if (missing.length) {
      throw new ContentError(join(room.dir, 'room.yaml'), `cheat-sheet(s) inconnue(s) : ${missing.join(', ')} (attendu : content/cheatsheets/<id>.yaml)`);
    }
  }
}

/** Synchronise content/rooms/* vers la base, dans une transaction unique (tout ou rien). */
export function syncContent(db: Db, contentDir: string): SyncReport {
  const loaded = loadAllRooms(contentDir); // valide tout AVANT d'écrire quoi que ce soit
  checkCheatsheetRefs(loaded, loadCheatsheets(contentDir).map((c) => c.id));
  const report: SyncReport = { created: [], updated: [], unchanged: [], unpublished: [], removedTasks: [] };

  db.transaction((tx) => {
    const txDb = tx as unknown as Db;
    for (const room of loaded) upsertRoom(txDb, room, report);
    const slugs = loaded.map((r) => r.spec.slug);
    const stale = txDb
      .select({ slug: rooms.slug })
      .from(rooms)
      .where(and(eq(rooms.isPublished, true), slugs.length ? notInArray(rooms.slug, slugs) : undefined))
      .all();
    for (const s of stale) {
      txDb.update(rooms).set({ isPublished: false }).where(eq(rooms.slug, s.slug)).run();
      report.unpublished.push(s.slug);
    }
  });
  return report;
}
