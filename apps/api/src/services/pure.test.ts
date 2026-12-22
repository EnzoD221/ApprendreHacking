import { describe, expect, it } from 'vitest';
import { addDays, localDay } from '../time.ts';
import { nextReview } from './review.ts';
import { displayedStreak, touchStreak } from './streak.ts';
import { computeXp } from './xp.ts';

describe('jour local', () => {
  it('respecte le fuseau (23h30 UTC = lendemain à Paris)', () => {
    const d = new Date('2026-12-20T23:30:00Z');
    expect(localDay(d, 'UTC')).toBe('2026-12-20');
    expect(localDay(d, 'Europe/Paris')).toBe('2026-12-21');
  });
  it('ajoute des jours à travers les mois', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('streak', () => {
  const s0 = { current: 0, best: 0, lastActiveDay: null };
  it('démarre à 1, incrémente le lendemain, ne double pas le même jour', () => {
    const s1 = touchStreak(s0, '2026-12-20');
    expect(s1.current).toBe(1);
    expect(touchStreak(s1, '2026-12-20')).toEqual(s1);
    const s2 = touchStreak(s1, '2026-12-21');
    expect(s2).toMatchObject({ current: 2, best: 2 });
  });
  it('repart à 1 après un jour manqué, en gardant le record', () => {
    const s = touchStreak({ current: 5, best: 5, lastActiveDay: '2026-12-10' }, '2026-12-12');
    expect(s).toMatchObject({ current: 1, best: 5 });
  });
  it("s'affiche à 0 si rien hier ni aujourd'hui", () => {
    const st = { current: 3, best: 3, lastActiveDay: '2026-12-18' };
    expect(displayedStreak(st, '2026-12-19')).toBe(3);
    expect(displayedStreak(st, '2026-12-20')).toBe(0);
  });
});

describe('revue espacée', () => {
  it('suit la progression 1 → 6 → interval × ease', () => {
    let s = { ease: 2.5, intervalDays: 1, repetitions: 0 };
    s = nextReview(s, 5);
    expect(s.intervalDays).toBe(1);
    s = nextReview(s, 5);
    expect(s.intervalDays).toBe(6);
    s = nextReview(s, 4);
    expect(s.intervalDays).toBeGreaterThan(6);
  });
  it('réinitialise sur un oubli', () => {
    expect(nextReview({ ease: 2.5, intervalDays: 20, repetitions: 4 }, 1)).toMatchObject({ intervalDays: 1, repetitions: 0 });
  });
});

describe('XP', () => {
  it('déduit les indices avec un plancher de 20 %', () => {
    expect(computeXp(20, [])).toBe(20);
    expect(computeXp(20, [3, 5])).toBe(12);
    expect(computeXp(20, [50])).toBe(4);
  });
});
