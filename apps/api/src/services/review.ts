/** Répétition espacée : variante simplifiée de SM-2. grade 0..5. */
export interface ReviewState {
  ease: number;
  intervalDays: number;
  repetitions: number;
}

export function nextReview(state: ReviewState, grade: number): ReviewState {
  if (grade < 3) return { ease: Math.max(1.3, state.ease - 0.2), intervalDays: 1, repetitions: 0 };
  const repetitions = state.repetitions + 1;
  const intervalDays =
    repetitions === 1 ? 1 : repetitions === 2 ? 6 : Math.round(state.intervalDays * state.ease);
  const ease = Math.max(1.3, state.ease + 0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02));
  return { ease: Math.round(ease * 100) / 100, intervalDays, repetitions };
}
