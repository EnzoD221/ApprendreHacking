import { addDays } from '../time.ts';

export interface StreakState {
  current: number;
  best: number;
  lastActiveDay: string | null;
}

/** Met à jour le streak quand une activité a lieu le jour `today`. */
export function touchStreak(state: StreakState, today: string): StreakState {
  if (state.lastActiveDay === today) return state;
  const current = state.lastActiveDay === addDays(today, -1) ? state.current + 1 : 1;
  return { current, best: Math.max(state.best, current), lastActiveDay: today };
}

/** Streak affiché : il tombe à 0 si aucune activité ni hier ni aujourd'hui. */
export function displayedStreak(state: StreakState, today: string): number {
  if (state.lastActiveDay === today || state.lastActiveDay === addDays(today, -1)) return state.current;
  return 0;
}
