/** XP gagnée : XP de base moins le coût des indices, avec un plancher de 20 % (on récompense la persévérance). */
export function computeXp(baseXp: number, hintCosts: number[]): number {
  const cost = hintCosts.reduce((a, b) => a + b, 0);
  return Math.max(Math.ceil(baseXp * 0.2), baseXp - cost);
}
