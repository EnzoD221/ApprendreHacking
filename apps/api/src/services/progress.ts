import { and, asc, eq, sql } from 'drizzle-orm';
import { dailyActivity, flags, profile, reviewCards, rooms, tasks, userProgress } from '@mjh/db';
import {
  datasetsSchema,
  scopeSchema,
  type AnswerType,
  type Domain,
  type HintResult,
  type HintView,
  type Normalizer,
  type ProgressStatus,
  type RoomDetail,
  type RoomMode,
  type RoomSummary,
  type SolutionResult,
  type SubmitResult,
  type TaskView,
  type ToolId,
} from '@mjh/shared';
import { matchesFlag } from '@mjh/shared/flags';
import type { AppContext } from '../context.ts';
import { badRequest, notFound } from '../errors.ts';
import { addDays, localDay } from '../time.ts';
import { recordEvent, resolveEvents } from './events.ts';
import { touchStreak } from './streak.ts';
import { computeXp } from './xp.ts';

type RoomRow = typeof rooms.$inferSelect;
type TaskRow = typeof tasks.$inferSelect;
type ProgressRow = typeof userProgress.$inferSelect;

const parseHints = (json: string): HintView[] =>
  (JSON.parse(json) as { text: string; xp_cost: number }[]).map((h) => ({ text: h.text, xpCost: h.xp_cost }));

export function getRoomBySlug(ctx: AppContext, slug: string): RoomRow {
  const room = ctx.db
    .select()
    .from(rooms)
    .where(and(eq(rooms.slug, slug), eq(rooms.isPublished, true)))
    .get();
  if (!room) throw notFound(`Room « ${slug} »`);
  return room;
}

function progressByTask(ctx: AppContext, roomId: number): Map<number, ProgressRow> {
  const rows = ctx.db
    .select()
    .from(userProgress)
    .where(and(eq(userProgress.profileId, ctx.profileId), eq(userProgress.roomId, roomId)))
    .all();
  return new Map(rows.map((r) => [r.taskId, r]));
}

function toSummary(room: RoomRow, roomTasks: TaskRow[], progress: Map<number, ProgressRow>): RoomSummary {
  let solved = 0;
  let earned = 0;
  for (const t of roomTasks) {
    const p = progress.get(t.id);
    if (p?.status === 'solved') solved++;
    earned += p?.xpEarned ?? 0;
  }
  return {
    slug: room.slug,
    title: room.title,
    summary: room.summary,
    domain: room.domain as Domain,
    mode: room.mode as RoomMode,
    difficulty: room.difficulty,
    estimatedMin: room.estimatedMin,
    tags: JSON.parse(room.tagsJson) as string[],
    tasksTotal: roomTasks.length,
    tasksSolved: solved,
    xpTotal: roomTasks.reduce((a, t) => a + t.xp, 0),
    xpEarned: earned,
  };
}

export function listRoomSummaries(ctx: AppContext): RoomSummary[] {
  const allRooms = ctx.db
    .select()
    .from(rooms)
    .where(eq(rooms.isPublished, true))
    .orderBy(asc(rooms.domain), asc(rooms.difficulty), asc(rooms.title))
    .all();
  const allTasks = ctx.db.select().from(tasks).all();
  const allProgress = ctx.db.select().from(userProgress).where(eq(userProgress.profileId, ctx.profileId)).all();
  const progress = new Map(allProgress.map((p) => [p.taskId, p]));
  return allRooms.map((r) =>
    toSummary(
      r,
      allTasks.filter((t) => t.roomId === r.id),
      progress,
    ),
  );
}

export function getRoomDetail(ctx: AppContext, slug: string, artifacts: string[]): RoomDetail {
  const room = getRoomBySlug(ctx, slug);
  const roomTasks = ctx.db.select().from(tasks).where(eq(tasks.roomId, room.id)).orderBy(asc(tasks.position)).all();
  const progress = progressByTask(ctx, room.id);
  const taskViews: TaskView[] = roomTasks.map((t) => {
    const p = progress.get(t.id);
    const hints = parseHints(t.hintsJson);
    const used = Math.min(p?.hintsUsed ?? 0, hints.length);
    const solved = p?.status === 'solved';
    return {
      id: t.id,
      key: t.key,
      position: t.position,
      title: t.title,
      bodyMd: t.bodyMd,
      answerType: t.answerType as AnswerType,
      answerPlaceholder: t.answerPlaceholder,
      xp: t.xp,
      status: (p?.status ?? 'open') as ProgressStatus,
      attempts: p?.attempts ?? 0,
      xpEarned: p?.xpEarned ?? 0,
      hintsTotal: hints.length,
      hintsRevealed: hints.slice(0, used),
      nextHintCost: solved || used >= hints.length ? null : (hints[used]?.xpCost ?? null),
      whyMd: solved ? t.whyMd : null,
      hasSolution: t.solutionMd !== null,
      solutionAvailable: t.solutionMd !== null && (solved || used >= hints.length),
      solutionRevealed: p?.solutionRevealed ?? false,
      solutionMd: p?.solutionRevealed ? t.solutionMd : null,
    };
  });
  return {
    ...toSummary(room, roomTasks, progress),
    briefMd: room.briefMd,
    scope: scopeSchema.parse(JSON.parse(room.scopeJson)),
    tools: JSON.parse(room.toolsJson) as ToolId[],
    simulator: room.simulator,
    artifacts,
    cheatsheets: JSON.parse(room.cheatsheetsJson) as string[],
    datasets: datasetsSchema.parse(JSON.parse(room.datasetsJson)),
    tasks: taskViews,
  };
}

function getTask(ctx: AppContext, taskId: number): { task: TaskRow; room: RoomRow } {
  const row = ctx.db
    .select({ task: tasks, room: rooms })
    .from(tasks)
    .innerJoin(rooms, eq(rooms.id, tasks.roomId))
    .where(and(eq(tasks.id, taskId), eq(rooms.isPublished, true)))
    .get();
  if (!row) throw notFound('Tâche');
  return row;
}

/** Récupère (ou crée) la ligne de progression d'une tâche. */
function ensureProgress(ctx: AppContext, task: TaskRow): ProgressRow {
  ctx.db
    .insert(userProgress)
    .values({
      profileId: ctx.profileId,
      roomId: task.roomId,
      taskId: task.id,
      status: 'open',
      startedAt: ctx.clock().toISOString(),
    })
    .onConflictDoNothing()
    .run();
  const row = ctx.db
    .select()
    .from(userProgress)
    .where(and(eq(userProgress.profileId, ctx.profileId), eq(userProgress.taskId, task.id)))
    .get();
  if (!row) throw new Error('progression introuvable après insertion');
  return row;
}

/** Enregistre une activité du jour (XP, tâches, temps) et met à jour le streak. */
export function recordActivity(ctx: AppContext, delta: { xp?: number; tasksSolved?: number; seconds?: number }): void {
  const today = localDay(ctx.clock(), ctx.config.timeZone);
  ctx.db
    .insert(dailyActivity)
    .values({
      profileId: ctx.profileId,
      day: today,
      xp: delta.xp ?? 0,
      tasksSolved: delta.tasksSolved ?? 0,
      seconds: delta.seconds ?? 0,
    })
    .onConflictDoUpdate({
      target: [dailyActivity.profileId, dailyActivity.day],
      set: {
        xp: sql`${dailyActivity.xp} + ${delta.xp ?? 0}`,
        tasksSolved: sql`${dailyActivity.tasksSolved} + ${delta.tasksSolved ?? 0}`,
        seconds: sql`${dailyActivity.seconds} + ${delta.seconds ?? 0}`,
      },
    })
    .run();
  const p = ctx.db.select().from(profile).where(eq(profile.id, ctx.profileId)).get();
  if (!p) return;
  const next = touchStreak(
    { current: p.streakCurrent, best: p.streakBest, lastActiveDay: p.lastActiveDay },
    today,
  );
  ctx.db
    .update(profile)
    .set({ streakCurrent: next.current, streakBest: next.best, lastActiveDay: next.lastActiveDay })
    .where(eq(profile.id, ctx.profileId))
    .run();
}

export function submitAnswer(ctx: AppContext, taskId: number, answer: string): SubmitResult {
  const { task, room } = getTask(ctx, taskId);
  if (task.answerType === 'none') throw badRequest('Cette tâche ne demande pas de réponse.');
  if (answer.trim() === '') throw badRequest('Réponse vide.');

  return ctx.db.transaction(() => {
    const progress = ensureProgress(ctx, task);
    if (progress.status === 'solved') {
      return {
        correct: true,
        decoy: false,
        message: 'Tâche déjà résolue.',
        xpEarned: 0,
        whyMd: task.whyMd,
        roomCompleted: false,
      };
    }

    const taskFlags = ctx.db.select().from(flags).where(eq(flags.taskId, task.id)).all();
    const matches = (f: (typeof taskFlags)[number]): boolean => {
      if (f.kind === 'dynamic') return f.pattern ? (ctx.validators.get(f.pattern)?.(answer) ?? false) : false;
      return matchesFlag(answer, {
        kind: f.kind,
        valueHash: f.valueHash,
        salt: f.salt,
        pattern: f.pattern,
        normalize: f.normalize as Normalizer,
      });
    };

    const attempts = progress.attempts + 1;
    const correct = taskFlags.some((f) => !f.isDecoy && matches(f));

    if (!correct) {
      ctx.db.update(userProgress).set({ attempts }).where(eq(userProgress.id, progress.id)).run();
      const decoy = taskFlags.find((f) => f.isDecoy && matches(f));
      if (decoy) {
        recordEvent(ctx, {
          roomId: room.id,
          taskId: task.id,
          kind: 'decoy_flag',
          severity: 'warn',
          source: 'validation',
          detail: { task: task.key },
          lessonMd: decoy.decoyFeedback,
        });
        return {
          correct: false,
          decoy: true,
          message: decoy.decoyFeedback ?? 'Piste trompeuse.',
          xpEarned: 0,
          whyMd: null,
          roomCompleted: false,
        };
      }
      return { correct: false, decoy: false, message: 'Réponse incorrecte.', xpEarned: 0, whyMd: null, roomCompleted: false };
    }

    const hints = parseHints(task.hintsJson).slice(0, progress.hintsUsed);
    // Corrigé lu avant la résolution : la tâche est validée, mais ne rapporte pas d'XP.
    const xp = progress.solutionRevealed ? 0 : computeXp(task.xp, hints.map((h) => h.xpCost));
    ctx.db
      .update(userProgress)
      .set({ attempts, status: 'solved', xpEarned: xp, solvedAt: ctx.clock().toISOString() })
      .where(eq(userProgress.id, progress.id))
      .run();
    recordActivity(ctx, { xp, tasksSolved: 1 });
    resolveEvents(ctx, room.id, task.id);

    if (task.reviewJson) {
      const review = JSON.parse(task.reviewJson) as { concept: string; answer: string };
      const today = localDay(ctx.clock(), ctx.config.timeZone);
      ctx.db
        .insert(reviewCards)
        .values({
          profileId: ctx.profileId,
          roomId: room.id,
          concept: review.concept,
          answerMd: review.answer,
          dueDay: addDays(today, 1),
        })
        .onConflictDoNothing()
        .run();
    }

    const remaining = ctx.db
      .select({ n: sql<number>`count(*)` })
      .from(tasks)
      .leftJoin(
        userProgress,
        and(eq(userProgress.taskId, tasks.id), eq(userProgress.profileId, ctx.profileId)),
      )
      .where(and(eq(tasks.roomId, room.id), sql`coalesce(${userProgress.status}, 'open') <> 'solved'`))
      .get();
    const roomCompleted = (remaining?.n ?? 1) === 0;
    if (roomCompleted) resolveEvents(ctx, room.id, null);

    return {
      correct: true,
      decoy: false,
      message: [
        roomCompleted ? 'Bonne réponse. Room terminée, bravo !' : 'Bonne réponse.',
        progress.solutionRevealed ? '(Corrigé consulté : 0 XP pour cette tâche.)' : '',
      ]
        .filter(Boolean)
        .join(' '),
      xpEarned: xp,
      whyMd: task.whyMd,
      roomCompleted,
    };
  });
}

export function revealHint(ctx: AppContext, taskId: number): HintResult {
  const { task } = getTask(ctx, taskId);
  const hints = parseHints(task.hintsJson);
  return ctx.db.transaction(() => {
    const progress = ensureProgress(ctx, task);
    if (progress.status === 'solved') throw badRequest('Tâche déjà résolue : les indices ne coûtent plus rien, ils sont inutiles.');
    if (progress.hintsUsed >= hints.length) throw badRequest("Plus d'indice disponible pour cette tâche.");
    const used = progress.hintsUsed + 1;
    ctx.db.update(userProgress).set({ hintsUsed: used }).where(eq(userProgress.id, progress.id)).run();
    const hint = hints[used - 1];
    if (!hint) throw new Error('indice introuvable');
    return {
      hint,
      hintsRevealed: hints.slice(0, used),
      nextHintCost: hints[used]?.xpCost ?? null,
    };
  });
}

export function revealSolution(ctx: AppContext, taskId: number): SolutionResult {
  const { task } = getTask(ctx, taskId);
  if (task.solutionMd === null) throw badRequest("Cette tâche n'a pas de corrigé.");
  const solutionMd = task.solutionMd;
  const hints = parseHints(task.hintsJson);
  return ctx.db.transaction(() => {
    const progress = ensureProgress(ctx, task);
    const solved = progress.status === 'solved';
    if (!solved && progress.hintsUsed < hints.length) {
      throw badRequest('Utilise d\'abord tous les indices : le corrigé se débloque ensuite.');
    }
    if (!progress.solutionRevealed) {
      ctx.db.update(userProgress).set({ solutionRevealed: true }).where(eq(userProgress.id, progress.id)).run();
    }
    return { solutionMd };
  });
}

export function heartbeat(ctx: AppContext, slug: string, taskId: number | null, seconds: number): void {
  const room = getRoomBySlug(ctx, slug);
  ctx.db.transaction(() => {
    if (taskId !== null) {
      const { task } = getTask(ctx, taskId);
      if (task.roomId !== room.id) throw badRequest("La tâche n'appartient pas à cette room.");
      const p = ensureProgress(ctx, task);
      ctx.db
        .update(userProgress)
        .set({ timeSpentS: p.timeSpentS + seconds })
        .where(eq(userProgress.id, p.id))
        .run();
    }
    recordActivity(ctx, { seconds });
  });
}
