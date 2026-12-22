// Copyright (c) 2023 FIRST.ORG, Inc., Red Hat, and contributors
// SPDX-License-Identifier: BSD-2-Clause
// Porté depuis https://github.com/RedHatProductSecurity/cvss-v4-calculator (modifié).
// Texte complet de la licence : THIRD_PARTY_NOTICES.md, à la racine du dépôt.

import { CVSS4_LOOKUP } from './cvss4-lookup.ts';

/**
 * Calculateur CVSS 4.0 (FIRST, novembre 2023), pur et sans dépendance : utilisé par l'API
 * (validation et stockage des findings) et par le cockpit (calculateur interactif).
 *
 * Algorithme de la spécification : le vecteur est rangé dans un « macro-vecteur » (EQ1..EQ6),
 * dont le score de référence est lu dans la table officielle, puis ajusté par interpolation
 * selon la distance de sévérité entre le vecteur et le vecteur le plus sévère de sa classe.
 * Transcription fidèle de l'implémentation de référence (FIRST / Red Hat cvss-v4-calculator).
 */

export interface Cvss4MetricDef {
  key: string;
  label: string;
  group: 'base' | 'threat' | 'environmental' | 'supplemental';
  /** Valeurs autorisées, dans l'ordre d'affichage ; « X » = non défini (métriques optionnelles). */
  values: { v: string; label: string }[];
}

const X = { v: 'X', label: 'Non défini (X)' };
const MOD_X = { v: 'X', label: 'Non modifié (X)' };

/** Métriques dans l'ordre imposé par la spécification pour la chaîne vectorielle. */
export const CVSS4_METRICS: Cvss4MetricDef[] = [
  {
    key: 'AV',
    label: "Vecteur d'attaque",
    group: 'base',
    values: [
      { v: 'N', label: 'Réseau (N)' },
      { v: 'A', label: 'Adjacent (A)' },
      { v: 'L', label: 'Local (L)' },
      { v: 'P', label: 'Physique (P)' },
    ],
  },
  {
    key: 'AC',
    label: "Complexité d'attaque",
    group: 'base',
    values: [
      { v: 'L', label: 'Faible (L)' },
      { v: 'H', label: 'Élevée (H)' },
    ],
  },
  {
    key: 'AT',
    label: "Prérequis d'attaque",
    group: 'base',
    values: [
      { v: 'N', label: 'Aucun (N)' },
      { v: 'P', label: 'Présents (P)' },
    ],
  },
  {
    key: 'PR',
    label: 'Privilèges requis',
    group: 'base',
    values: [
      { v: 'N', label: 'Aucun (N)' },
      { v: 'L', label: 'Faibles (L)' },
      { v: 'H', label: 'Élevés (H)' },
    ],
  },
  {
    key: 'UI',
    label: 'Interaction utilisateur',
    group: 'base',
    values: [
      { v: 'N', label: 'Aucune (N)' },
      { v: 'P', label: 'Passive (P)' },
      { v: 'A', label: 'Active (A)' },
    ],
  },
  {
    key: 'VC',
    label: 'Confidentialité (système vulnérable)',
    group: 'base',
    values: [
      { v: 'H', label: 'Élevée (H)' },
      { v: 'L', label: 'Faible (L)' },
      { v: 'N', label: 'Aucune (N)' },
    ],
  },
  {
    key: 'VI',
    label: 'Intégrité (système vulnérable)',
    group: 'base',
    values: [
      { v: 'H', label: 'Élevée (H)' },
      { v: 'L', label: 'Faible (L)' },
      { v: 'N', label: 'Aucune (N)' },
    ],
  },
  {
    key: 'VA',
    label: 'Disponibilité (système vulnérable)',
    group: 'base',
    values: [
      { v: 'H', label: 'Élevée (H)' },
      { v: 'L', label: 'Faible (L)' },
      { v: 'N', label: 'Aucune (N)' },
    ],
  },
  {
    key: 'SC',
    label: 'Confidentialité (systèmes en aval)',
    group: 'base',
    values: [
      { v: 'H', label: 'Élevée (H)' },
      { v: 'L', label: 'Faible (L)' },
      { v: 'N', label: 'Aucune (N)' },
    ],
  },
  {
    key: 'SI',
    label: 'Intégrité (systèmes en aval)',
    group: 'base',
    values: [
      { v: 'H', label: 'Élevée (H)' },
      { v: 'L', label: 'Faible (L)' },
      { v: 'N', label: 'Aucune (N)' },
    ],
  },
  {
    key: 'SA',
    label: 'Disponibilité (systèmes en aval)',
    group: 'base',
    values: [
      { v: 'H', label: 'Élevée (H)' },
      { v: 'L', label: 'Faible (L)' },
      { v: 'N', label: 'Aucune (N)' },
    ],
  },
  {
    key: 'E',
    label: "Maturité de l'exploit",
    group: 'threat',
    values: [
      X,
      { v: 'A', label: 'Attaqué (A)' },
      { v: 'P', label: 'PoC publique (P)' },
      { v: 'U', label: 'Non rapporté (U)' },
    ],
  },
  {
    key: 'CR',
    label: 'Besoin de confidentialité',
    group: 'environmental',
    values: [
      X,
      { v: 'H', label: 'Élevé (H)' },
      { v: 'M', label: 'Moyen (M)' },
      { v: 'L', label: 'Faible (L)' },
    ],
  },
  {
    key: 'IR',
    label: "Besoin d'intégrité",
    group: 'environmental',
    values: [
      X,
      { v: 'H', label: 'Élevé (H)' },
      { v: 'M', label: 'Moyen (M)' },
      { v: 'L', label: 'Faible (L)' },
    ],
  },
  {
    key: 'AR',
    label: 'Besoin de disponibilité',
    group: 'environmental',
    values: [
      X,
      { v: 'H', label: 'Élevé (H)' },
      { v: 'M', label: 'Moyen (M)' },
      { v: 'L', label: 'Faible (L)' },
    ],
  },
  {
    key: 'MAV',
    label: "Vecteur d'attaque modifié",
    group: 'environmental',
    values: [
      MOD_X,
      { v: 'N', label: 'N' },
      { v: 'A', label: 'A' },
      { v: 'L', label: 'L' },
      { v: 'P', label: 'P' },
    ],
  },
  {
    key: 'MAC',
    label: 'Complexité modifiée',
    group: 'environmental',
    values: [MOD_X, { v: 'L', label: 'L' }, { v: 'H', label: 'H' }],
  },
  {
    key: 'MAT',
    label: 'Prérequis modifiés',
    group: 'environmental',
    values: [MOD_X, { v: 'N', label: 'N' }, { v: 'P', label: 'P' }],
  },
  {
    key: 'MPR',
    label: 'Privilèges modifiés',
    group: 'environmental',
    values: [MOD_X, { v: 'N', label: 'N' }, { v: 'L', label: 'L' }, { v: 'H', label: 'H' }],
  },
  {
    key: 'MUI',
    label: 'Interaction modifiée',
    group: 'environmental',
    values: [MOD_X, { v: 'N', label: 'N' }, { v: 'P', label: 'P' }, { v: 'A', label: 'A' }],
  },
  {
    key: 'MVC',
    label: 'VC modifiée',
    group: 'environmental',
    values: [MOD_X, { v: 'H', label: 'H' }, { v: 'L', label: 'L' }, { v: 'N', label: 'N' }],
  },
  {
    key: 'MVI',
    label: 'VI modifiée',
    group: 'environmental',
    values: [MOD_X, { v: 'H', label: 'H' }, { v: 'L', label: 'L' }, { v: 'N', label: 'N' }],
  },
  {
    key: 'MVA',
    label: 'VA modifiée',
    group: 'environmental',
    values: [MOD_X, { v: 'H', label: 'H' }, { v: 'L', label: 'L' }, { v: 'N', label: 'N' }],
  },
  {
    key: 'MSC',
    label: 'SC modifiée',
    group: 'environmental',
    values: [MOD_X, { v: 'H', label: 'H' }, { v: 'L', label: 'L' }, { v: 'N', label: 'N' }],
  },
  {
    key: 'MSI',
    label: 'SI modifiée',
    group: 'environmental',
    values: [
      MOD_X,
      { v: 'S', label: 'Sûreté (S)' },
      { v: 'H', label: 'H' },
      { v: 'L', label: 'L' },
      { v: 'N', label: 'N' },
    ],
  },
  {
    key: 'MSA',
    label: 'SA modifiée',
    group: 'environmental',
    values: [
      MOD_X,
      { v: 'S', label: 'Sûreté (S)' },
      { v: 'H', label: 'H' },
      { v: 'L', label: 'L' },
      { v: 'N', label: 'N' },
    ],
  },
  {
    key: 'S',
    label: 'Sûreté',
    group: 'supplemental',
    values: [X, { v: 'N', label: 'Négligeable (N)' }, { v: 'P', label: 'Présente (P)' }],
  },
  {
    key: 'AU',
    label: 'Automatisable',
    group: 'supplemental',
    values: [X, { v: 'N', label: 'Non (N)' }, { v: 'Y', label: 'Oui (Y)' }],
  },
  {
    key: 'R',
    label: 'Rétablissement',
    group: 'supplemental',
    values: [
      X,
      { v: 'A', label: 'Automatique (A)' },
      { v: 'U', label: 'Utilisateur (U)' },
      { v: 'I', label: 'Irrécupérable (I)' },
    ],
  },
  {
    key: 'V',
    label: 'Densité de valeur',
    group: 'supplemental',
    values: [X, { v: 'D', label: 'Diffuse (D)' }, { v: 'C', label: 'Concentrée (C)' }],
  },
  {
    key: 'RE',
    label: 'Effort de réponse',
    group: 'supplemental',
    values: [
      X,
      { v: 'L', label: 'Faible (L)' },
      { v: 'M', label: 'Modéré (M)' },
      { v: 'H', label: 'Élevé (H)' },
    ],
  },
  {
    key: 'U',
    label: 'Urgence fournisseur',
    group: 'supplemental',
    values: [
      X,
      { v: 'Clear', label: 'Clear' },
      { v: 'Green', label: 'Green' },
      { v: 'Amber', label: 'Amber' },
      { v: 'Red', label: 'Red' },
    ],
  },
];

export const CVSS4_BASE_KEYS = [
  'AV',
  'AC',
  'AT',
  'PR',
  'UI',
  'VC',
  'VI',
  'VA',
  'SC',
  'SI',
  'SA',
] as const;

export type Cvss4Severity = 'None' | 'Low' | 'Medium' | 'High' | 'Critical';

export const CVSS4_SEVERITY_LABELS: Record<Cvss4Severity, string> = {
  None: 'Aucune',
  Low: 'Faible',
  Medium: 'Moyenne',
  High: 'Élevée',
  Critical: 'Critique',
};

export interface Cvss4Result {
  /** Vecteur normalisé (ordre officiel, sans les métriques « X »). */
  vector: string;
  score: number;
  severity: Cvss4Severity;
  /** Nomenclature FIRST : CVSS-B (base), CVSS-BT (+ menace), CVSS-BE, CVSS-BTE. */
  nomenclature: 'CVSS-B' | 'CVSS-BT' | 'CVSS-BE' | 'CVSS-BTE';
  macroVector: string;
  metrics: Record<string, string>;
}

export class Cvss4Error extends Error {}

const DEFS = new Map(CVSS4_METRICS.map((m) => [m.key, m]));

/** Analyse une chaîne « CVSS:4.0/AV:N/... » ; lève Cvss4Error avec un message en français. */
export function parseCvss4(vector: string): Record<string, string> {
  const trimmed = vector.trim();
  if (!trimmed.startsWith('CVSS:4.0/'))
    throw new Cvss4Error('Le vecteur doit commencer par « CVSS:4.0/ ».');
  const metrics: Record<string, string> = {};
  for (const part of trimmed.slice('CVSS:4.0/'.length).split('/')) {
    const [key, value, extra] = part.split(':');
    if (!key || value === undefined || extra !== undefined)
      throw new Cvss4Error(`Élément invalide « ${part} ».`);
    const def = DEFS.get(key);
    if (!def) throw new Cvss4Error(`Métrique inconnue « ${key} ».`);
    if (key in metrics) throw new Cvss4Error(`Métrique « ${key} » répétée.`);
    if (!def.values.some((x) => x.v === value))
      throw new Cvss4Error(`Valeur « ${value} » invalide pour ${key}.`);
    metrics[key] = value;
  }
  const missing = CVSS4_BASE_KEYS.filter((k) => !(k in metrics));
  if (missing.length) throw new Cvss4Error(`Métriques de base manquantes : ${missing.join(', ')}.`);
  return metrics;
}

/** Construit le vecteur normalisé (ordre officiel, métriques « X » omises). */
export function buildCvss4Vector(metrics: Record<string, string>): string {
  const parts = CVSS4_METRICS.filter(
    (d) => metrics[d.key] !== undefined && metrics[d.key] !== 'X',
  ).map((d) => `${d.key}:${metrics[d.key]}`);
  return `CVSS:4.0/${parts.join('/')}`;
}

export function cvss4Severity(score: number): Cvss4Severity {
  if (score === 0) return 'None';
  if (score <= 3.9) return 'Low';
  if (score <= 6.9) return 'Medium';
  if (score <= 8.9) return 'High';
  return 'Critical';
}

/* ---------- Constantes de l'algorithme (spécification FIRST) ---------- */

const MAX_COMPOSED = {
  eq1: {
    0: ['AV:N/PR:N/UI:N/'],
    1: ['AV:A/PR:N/UI:N/', 'AV:N/PR:L/UI:N/', 'AV:N/PR:N/UI:P/'],
    2: ['AV:P/PR:N/UI:N/', 'AV:A/PR:L/UI:P/'],
  },
  eq2: { 0: ['AC:L/AT:N/'], 1: ['AC:H/AT:N/', 'AC:L/AT:P/'] },
  eq3: {
    0: {
      0: ['VC:H/VI:H/VA:H/CR:H/IR:H/AR:H/'],
      1: ['VC:H/VI:H/VA:L/CR:M/IR:M/AR:H/', 'VC:H/VI:H/VA:H/CR:M/IR:M/AR:M/'],
    },
    1: {
      0: ['VC:L/VI:H/VA:H/CR:H/IR:H/AR:H/', 'VC:H/VI:L/VA:H/CR:H/IR:H/AR:H/'],
      1: [
        'VC:L/VI:H/VA:L/CR:H/IR:M/AR:H/',
        'VC:L/VI:H/VA:H/CR:H/IR:M/AR:M/',
        'VC:H/VI:L/VA:H/CR:M/IR:H/AR:M/',
        'VC:H/VI:L/VA:L/CR:M/IR:H/AR:H/',
        'VC:L/VI:L/VA:H/CR:H/IR:H/AR:M/',
      ],
    },
    2: { 1: ['VC:L/VI:L/VA:L/CR:H/IR:H/AR:H/'] },
  },
  eq4: { 0: ['SC:H/SI:S/SA:S/'], 1: ['SC:H/SI:H/SA:H/'], 2: ['SC:L/SI:L/SA:L/'] },
  eq5: { 0: ['E:A/'], 1: ['E:P/'], 2: ['E:U/'] },
} as const;

const MAX_SEVERITY = {
  eq1: [1, 4, 5],
  eq2: [1, 2],
  eq3eq6: [
    [7, 6],
    [8, 8],
    [undefined, 10],
  ],
  eq4: [6, 5, 4],
} as const;

const LEVELS: Record<string, Record<string, number>> = {
  AV: { N: 0, A: 0.1, L: 0.2, P: 0.3 },
  PR: { N: 0, L: 0.1, H: 0.2 },
  UI: { N: 0, P: 0.1, A: 0.2 },
  AC: { L: 0, H: 0.1 },
  AT: { N: 0, P: 0.1 },
  VC: { H: 0, L: 0.1, N: 0.2 },
  VI: { H: 0, L: 0.1, N: 0.2 },
  VA: { H: 0, L: 0.1, N: 0.2 },
  SC: { H: 0.1, L: 0.2, N: 0.3 },
  SI: { S: 0, H: 0.1, L: 0.2, N: 0.3 },
  SA: { S: 0, H: 0.1, L: 0.2, N: 0.3 },
  CR: { H: 0, M: 0.1, L: 0.2 },
  IR: { H: 0, M: 0.1, L: 0.2 },
  AR: { H: 0, M: 0.1, L: 0.2 },
};

/** Valeur effective d'une métrique (métrique modifiée prioritaire, valeurs par défaut de la spec). */
function effective(metrics: Record<string, string>, key: string): string {
  const selected = metrics[key] ?? 'X';
  if (key === 'E' && selected === 'X') return 'A';
  if ((key === 'CR' || key === 'IR' || key === 'AR') && selected === 'X') return 'H';
  const modified = metrics[`M${key}`];
  if (modified !== undefined && modified !== 'X') return modified;
  return selected;
}

export function cvss4MacroVector(metrics: Record<string, string>): string {
  const m = (k: string) => effective(metrics, k);
  let eq1: number;
  if (m('AV') === 'N' && m('PR') === 'N' && m('UI') === 'N') eq1 = 0;
  else if ((m('AV') === 'N' || m('PR') === 'N' || m('UI') === 'N') && m('AV') !== 'P') eq1 = 1;
  else eq1 = 2;

  const eq2 = m('AC') === 'L' && m('AT') === 'N' ? 0 : 1;

  let eq3: number;
  if (m('VC') === 'H' && m('VI') === 'H') eq3 = 0;
  else if (m('VC') === 'H' || m('VI') === 'H' || m('VA') === 'H') eq3 = 1;
  else eq3 = 2;

  let eq4: number;
  if (m('MSI') === 'S' || m('MSA') === 'S') eq4 = 0;
  else if (m('SC') === 'H' || m('SI') === 'H' || m('SA') === 'H') eq4 = 1;
  else eq4 = 2;

  const eq5 = m('E') === 'A' ? 0 : m('E') === 'P' ? 1 : 2;

  const eq6 =
    (m('CR') === 'H' && m('VC') === 'H') ||
    (m('IR') === 'H' && m('VI') === 'H') ||
    (m('AR') === 'H' && m('VA') === 'H')
      ? 0
      : 1;
  return `${eq1}${eq2}${eq3}${eq4}${eq5}${eq6}`;
}

function extract(metric: string, maxVector: string): string {
  const re = new RegExp(`(?:^|/)${metric}:([A-Z]+)`);
  return re.exec(maxVector)?.[1] ?? '';
}

/** Arrondi « au dixième supérieur à partir de .05 », avec un epsilon contre les erreurs de flottants. */
function roundScore(x: number): number {
  return Math.floor((x + 1e-6) * 10 + 0.5) / 10;
}

function computeScore(metrics: Record<string, string>, macro: string): number {
  const m = (k: string) => effective(metrics, k);
  if (['VC', 'VI', 'VA', 'SC', 'SI', 'SA'].every((k) => m(k) === 'N')) return 0;

  const lookup = (key: string): number => CVSS4_LOOKUP[key] ?? Number.NaN;
  let value = lookup(macro);
  const [eq1, eq2, eq3, eq4, eq5, eq6] = macro.split('').map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const mv = (a: number, b: number, c: number, d: number, e: number, f: number) =>
    `${a}${b}${c}${d}${e}${f}`;

  const scoreEq1Next = lookup(mv(eq1 + 1, eq2, eq3, eq4, eq5, eq6));
  const scoreEq2Next = lookup(mv(eq1, eq2 + 1, eq3, eq4, eq5, eq6));
  let scoreEq3Eq6Next: number;
  if (eq3 === 0 && eq6 === 0) {
    scoreEq3Eq6Next = Math.max(
      lookup(mv(eq1, eq2, eq3, eq4, eq5, eq6 + 1)),
      lookup(mv(eq1, eq2, eq3 + 1, eq4, eq5, eq6)),
    );
  } else if (eq3 === 1 && eq6 === 0) {
    scoreEq3Eq6Next = lookup(mv(eq1, eq2, eq3, eq4, eq5, eq6 + 1));
  } else if ((eq3 === 0 || eq3 === 1) && eq6 === 1) {
    scoreEq3Eq6Next = lookup(mv(eq1, eq2, eq3 + 1, eq4, eq5, eq6));
  } else {
    scoreEq3Eq6Next = lookup(mv(eq1, eq2, eq3 + 1, eq4, eq5, eq6 + 1));
  }
  const scoreEq4Next = lookup(mv(eq1, eq2, eq3, eq4 + 1, eq5, eq6));
  const scoreEq5Next = lookup(mv(eq1, eq2, eq3, eq4, eq5 + 1, eq6));

  const eq3Group = MAX_COMPOSED.eq3[eq3 as 0 | 1 | 2] as Record<number, readonly string[]>;
  const maxVectors: string[] = [];
  for (const a of MAX_COMPOSED.eq1[eq1 as 0 | 1 | 2])
    for (const b of MAX_COMPOSED.eq2[eq2 as 0 | 1])
      for (const c of eq3Group[eq6] ?? [])
        for (const d of MAX_COMPOSED.eq4[eq4 as 0 | 1 | 2])
          for (const e of MAX_COMPOSED.eq5[eq5 as 0 | 1 | 2]) maxVectors.push(a + b + c + d + e);

  const keys = ['AV', 'PR', 'UI', 'AC', 'AT', 'VC', 'VI', 'VA', 'SC', 'SI', 'SA', 'CR', 'IR', 'AR'];
  let dist: Record<string, number> = {};
  for (const maxVector of maxVectors) {
    dist = {};
    for (const k of keys)
      dist[k] = (LEVELS[k]?.[m(k)] ?? 0) - (LEVELS[k]?.[extract(k, maxVector)] ?? 0);
    if (Object.values(dist).every((d) => d >= 0)) break;
  }
  const d = (k: string) => dist[k] ?? 0;
  const currentEq1 = d('AV') + d('PR') + d('UI');
  const currentEq2 = d('AC') + d('AT');
  const currentEq3Eq6 = d('VC') + d('VI') + d('VA') + d('CR') + d('IR') + d('AR');
  const currentEq4 = d('SC') + d('SI') + d('SA');

  const step = 0.1;
  const maxSeverityEq1 = (MAX_SEVERITY.eq1[eq1] ?? 1) * step;
  const maxSeverityEq2 = (MAX_SEVERITY.eq2[eq2] ?? 1) * step;
  const maxSeverityEq3Eq6 = (MAX_SEVERITY.eq3eq6[eq3]?.[eq6] ?? 1) * step;
  const maxSeverityEq4 = (MAX_SEVERITY.eq4[eq4] ?? 1) * step;

  let n = 0;
  let total = 0;
  const contribute = (available: number, percent: number) => {
    if (!Number.isNaN(available) && available >= 0) {
      n++;
      total += available * percent;
    }
  };
  contribute(value - scoreEq1Next, currentEq1 / maxSeverityEq1);
  contribute(value - scoreEq2Next, currentEq2 / maxSeverityEq2);
  contribute(value - scoreEq3Eq6Next, currentEq3Eq6 / maxSeverityEq3Eq6);
  contribute(value - scoreEq4Next, currentEq4 / maxSeverityEq4);
  contribute(value - scoreEq5Next, 0);

  value -= n === 0 ? 0 : total / n;
  return roundScore(Math.min(10, Math.max(0, value)));
}

/** Score complet d'un vecteur CVSS 4.0. */
export function scoreCvss4(vector: string): Cvss4Result {
  const metrics = parseCvss4(vector);
  const macroVector = cvss4MacroVector(metrics);
  const score = computeScore(metrics, macroVector);
  const has = (keys: string[]) => keys.some((k) => metrics[k] !== undefined && metrics[k] !== 'X');
  const threat = has(['E']);
  const env = has([
    'CR',
    'IR',
    'AR',
    'MAV',
    'MAC',
    'MAT',
    'MPR',
    'MUI',
    'MVC',
    'MVI',
    'MVA',
    'MSC',
    'MSI',
    'MSA',
  ]);
  const nomenclature = threat && env ? 'CVSS-BTE' : threat ? 'CVSS-BT' : env ? 'CVSS-BE' : 'CVSS-B';
  return {
    vector: buildCvss4Vector(metrics),
    score,
    severity: cvss4Severity(score),
    nomenclature,
    macroVector,
    metrics,
  };
}

/** Variante qui ne lève pas : renvoie null si le vecteur est invalide. */
export function tryScoreCvss4(vector: string): Cvss4Result | null {
  try {
    return scoreCvss4(vector);
  } catch {
    return null;
  }
}
