import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { dailyActivity, profile, reviewCards, rooms, tasks, userProgress } from '@mjh/db';
import { DOMAINS, type DashboardView, type Domain, type ReviewCardView } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { notFound } from '../errors.ts';
import { addDays, localDay } from '../time.ts';
import { listEvents } from './events.ts';
import { listRoomSummaries } from './progress.ts';
import { nextReview } from './review.ts';
import { displayedStreak } from './streak.ts';

export function dueReviews(ctx: AppContext, today: string): ReviewCardView[] {
  return ctx.db
    .select({ c: reviewCards, slug: rooms.slug })
    .from(reviewCards)
    .leftJoin(rooms, eq(rooms.id, reviewCards.roomId))
    .where(and(eq(reviewCards.profileId, ctx.profileId), lte(reviewCards.dueDay, today)))
    .orderBy(asc(reviewCards.dueDay))
    .limit(20)
    .all()
    .map(({ c, slug }) => ({
      id: c.id,
      concept: c.concept,
      answerMd: c.answerMd,
      roomSlug: slug,
      dueDay: c.dueDay,
      intervalDays: c.intervalDays,
    }));
}

export function gradeReview(ctx: AppContext, id: number, grade: number): ReviewCardView {
  const card = ctx.db
    .select()
    .from(reviewCards)
    .where(and(eq(reviewCards.id, id), eq(reviewCards.profileId, ctx.profileId)))
    .get();
  if (!card) throw notFound('Carte de révision');
  const next = nextReview(card, grade);
  const today = localDay(ctx.clock(), ctx.config.timeZone);
  const dueDay = addDays(today, next.intervalDays);
  ctx.db
    .update(reviewCards)
    .set({ ease: next.ease, intervalDays: next.intervalDays, repetitions: next.repetitions, dueDay })
    .where(eq(reviewCards.id, id))
    .run();
  return {
    id,
    concept: card.concept,
    answerMd: card.answerMd,
    roomSlug: null,
    dueDay,
    intervalDays: next.intervalDays,
  };
}

export function getDashboard(ctx: AppContext): DashboardView {
  const today = localDay(ctx.clock(), ctx.config.timeZone);
  const p = ctx.db.select().from(profile).where(eq(profile.id, ctx.profileId)).get();
  if (!p) throw notFound('Profil');

  const xpRows = ctx.db
    .select({ domain: rooms.domain, xp: sql<number>`coalesce(sum(${userProgress.xpEarned}), 0)` })
    .from(userProgress)
    .innerJoin(tasks, eq(tasks.id, userProgress.taskId))
    .innerJoin(rooms, eq(rooms.id, tasks.roomId))
    .where(eq(userProgress.profileId, ctx.profileId))
    .groupBy(rooms.domain)
    .all();
  const xpByDomain = Object.fromEntries(DOMAINS.map((d) => [d, 0])) as Record<Domain, number>;
  for (const r of xpRows) xpByDomain[r.domain as Domain] = Number(r.xp);
  const totalXp = Object.values(xpByDomain).reduce((a, b) => a + b, 0);

  const since = addDays(today, -83); // 12 semaines pour la heatmap
  const activity = ctx.db
    .select()
    .from(dailyActivity)
    .where(and(eq(dailyActivity.profileId, ctx.profileId), gte(dailyActivity.day, since)))
    .orderBy(desc(dailyActivity.day))
    .all()
    .map((a) => ({ day: a.day, xp: a.xp, tasksSolved: a.tasksSolved, minutes: Math.round(a.seconds / 60) }));

  const inProgress = listRoomSummaries(ctx).filter(
    (r) => r.tasksSolved > 0 && r.tasksSolved < r.tasksTotal,
  );

  return {
    profile: {
      displayName: p.displayName,
      streakCurrent: displayedStreak(
        { current: p.streakCurrent, best: p.streakBest, lastActiveDay: p.lastActiveDay },
        today,
      ),
      streakBest: p.streakBest,
      totalXp,
      today,
    },
    xpByDomain,
    activity,
    inProgress,
    reviewsDue: dueReviews(ctx, today),
    recentEvents: listEvents(ctx, { limit: 8 }),
  };
}
