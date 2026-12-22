import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Cvss4Error, buildCvss4Vector, parseCvss4, scoreCvss4, tryScoreCvss4 } from './cvss4.ts';

/** 600 vecteurs (base, menace, environnement) scorés par l'implémentation Python de référence (paquet « cvss »). */
const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures/cvss4-vectors.json', import.meta.url), 'utf8'),
) as [string, number][];

describe('CVSS 4.0', () => {
  it('reproduit les exemples de la spécification', () => {
    expect(
      scoreCvss4('CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N'),
    ).toMatchObject({
      score: 9.3,
      severity: 'Critical',
      nomenclature: 'CVSS-B',
      macroVector: '000200',
    });
    expect(
      scoreCvss4('CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N').score,
    ).toBe(7.1);
    expect(
      scoreCvss4('CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N'),
    ).toMatchObject({ score: 0, severity: 'None' });
  });

  it(`concorde avec l'implémentation de référence sur ${fixtures.length} vecteurs`, () => {
    const mismatches = fixtures.filter(([v, expected]) => scoreCvss4(v).score !== expected);
    expect(mismatches).toEqual([]);
  });

  it('normalise le vecteur (ordre officiel, X omis) et calcule la nomenclature', () => {
    const r = scoreCvss4(
      'CVSS:4.0/VC:H/AV:N/AC:L/AT:N/PR:N/UI:N/VI:H/VA:H/SC:N/SI:N/SA:N/E:P/CR:X',
    );
    expect(r.vector).toBe('CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N/E:P');
    expect(r.nomenclature).toBe('CVSS-BT');
    expect(buildCvss4Vector(parseCvss4(r.vector))).toBe(r.vector);
  });

  it('refuse les vecteurs invalides avec un message explicite', () => {
    expect(() => parseCvss4('CVSS:3.1/AV:N')).toThrow(Cvss4Error);
    expect(() => parseCvss4('CVSS:4.0/AV:N/AC:L')).toThrow(/manquantes/);
    expect(() =>
      parseCvss4('CVSS:4.0/AV:Z/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N'),
    ).toThrow(/invalide/);
    expect(() =>
      parseCvss4('CVSS:4.0/AV:N/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N'),
    ).toThrow(/répétée/);
    expect(tryScoreCvss4('n importe quoi')).toBeNull();
  });
});
