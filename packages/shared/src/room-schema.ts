import { z } from 'zod';
import { labSpecSchema } from './lab.ts';
import { CHEATSHEET_CATEGORIES, DOMAINS, NORMALIZERS, ROOM_MODES, ANSWER_TYPES, TOOLS } from './domain.ts';

/** Format d'un fichier content/rooms/<slug>/room.yaml (voir docs/ROOM_AUTHORING.md). */

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug attendu en kebab-case (a-z, 0-9, -)');

export const hintSchema = z.object({
  text: z.string().min(1),
  xp_cost: z.number().int().min(0).max(100).default(2),
});

const hex64 = z.string().regex(/^[a-f0-9]{64}$/, 'hash SHA-256 hexadécimal attendu');

export const flagSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('static'),
    hash: hex64,
    salt: z.string().min(8),
    normalize: z.enum(NORMALIZERS).default('trim'),
    decoy: z.boolean().default(false),
    decoy_feedback: z.string().optional(),
  }),
  z.object({
    kind: z.literal('regex'),
    pattern: z.string().min(1),
    normalize: z.enum(NORMALIZERS).default('trim'),
    decoy: z.boolean().default(false),
    decoy_feedback: z.string().optional(),
  }),
  z.object({
    /** Validation par rejeu côté API (ex. « pas d'exploit prouvé, pas de rapport »). */
    kind: z.literal('dynamic'),
    validator: z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/, 'validateur attendu : <simulateur>/<nom>'),
    normalize: z.enum(NORMALIZERS).default('trim'),
    decoy: z.literal(false).default(false),
    decoy_feedback: z.undefined().optional(),
  }),
]);
export type FlagSpec = z.infer<typeof flagSchema>;

export const reviewSchema = z.object({
  concept: z.string().min(1),
  answer: z.string().min(1),
});

export const taskSchema = z
  .object({
    key: slug,
    title: z.string().min(1),
    /** Fichier Markdown relatif au dossier de la room (cours + consigne). */
    body: z.string().min(1),
    /** Explication du « pourquoi », affichée après la résolution. */
    why: z.string().optional(),
    /** Corrigé Markdown (relatif au dossier de la room), révélable une fois les indices épuisés. */
    solution: z.string().min(1).optional(),
    answer_type: z.enum(ANSWER_TYPES),
    answer_placeholder: z.string().optional(),
    xp: z.number().int().min(0).max(500).default(10),
    hints: z.array(hintSchema).default([]),
    flags: z.array(flagSchema).default([]),
    review: reviewSchema.optional(),
  })
  .superRefine((task, ctx) => {
    const real = task.flags.filter((f) => !f.decoy);
    if (task.answer_type !== 'none' && real.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: `la tâche « ${task.key} » attend une réponse mais n'a aucun flag valide (non leurre)`,
        path: ['flags'],
      });
    }
    for (const [i, f] of task.flags.entries()) {
      if (f.kind === 'regex') {
        try {
          new RegExp(f.pattern);
        } catch {
          ctx.addIssue({ code: 'custom', message: 'expression régulière invalide', path: ['flags', i] });
        }
      }
      if (f.decoy && !f.decoy_feedback) {
        ctx.addIssue({
          code: 'custom',
          message: 'un flag leurre doit avoir un decoy_feedback pédagogique',
          path: ['flags', i, 'decoy_feedback'],
        });
      }
    }
  });
export type TaskSpec = z.infer<typeof taskSchema>;

export const scopeSchema = z.object({
  in: z.array(z.string()).default([]),
  out: z.array(z.string()).default([]),
  rules: z.array(z.string()).default([]),
});
export type Scope = z.infer<typeof scopeSchema>;

const datasetPath = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/i, 'chemin relatif simple attendu (ex. siem/auth.jsonl)')
  .refine((p) => !p.split('/').includes('..'), 'chemin hors du dossier de la room');

export const datasetsSchema = z.object({
  /** Journaux JSON Lines indexés par le SIEM (un événement JSON par ligne, champ « @timestamp » ISO 8601). */
  siem: z.array(datasetPath.refine((p) => p.endsWith('.jsonl'), 'fichier .jsonl attendu')).default([]),
  /** Captures réseau au format libpcap (.pcap). */
  pcap: z.array(datasetPath.refine((p) => p.endsWith('.pcap'), 'fichier .pcap attendu')).default([]),
  /** Code source soumis à la revue SAST. */
  code: z.array(datasetPath).default([]),
  /** Traces d'exécution d'agents IA (Phase 4), triées par ordre chronologique. */
  traces: z.array(datasetPath.refine((p) => p.endsWith('.json'), 'fichier .json attendu')).default([]),
  /** Graphes Active Directory (Phase 4). */
  graph: z.array(datasetPath.refine((p) => p.endsWith('.json'), 'fichier .json attendu')).default([]),
});
export type Datasets = z.infer<typeof datasetsSchema>;

export const roomSchema = z
  .object({
    slug,
    title: z.string().min(1),
    summary: z.string().min(1),
    domain: z.enum(DOMAINS),
    mode: z.enum(ROOM_MODES),
    difficulty: z.number().int().min(1).max(5),
    estimated_min: z.number().int().min(5).max(600),
    /** Fichier Markdown du brief de mission. */
    brief: z.string().min(1),
    scope: scopeSchema.default({ in: [], out: [], rules: [] }),
    tools: z.array(z.enum(TOOLS)).min(1),
    /** Identifiant du simulateur côté API (Phase 1), si la room en utilise un. */
    simulator: z.enum(['web-waf', 'rag-helpbot', 'shop-api']).optional(),
    /** Jeux de données des émulateurs (Phases 3 et 4), chemins relatifs au dossier de la room. */
    datasets: datasetsSchema.default({ siem: [], pcap: [], code: [], traces: [], graph: [] }),
    /** Lab Docker piloté par le cockpit (Phase 5). */
    lab: labSpecSchema.optional(),
    tags: z.array(z.string()).default([]),
    /** Cheat-sheets proposées dans le cockpit (identifiants de content/cheatsheets/<id>.yaml). */
    cheatsheets: z.array(slug).default([]),
    tasks: z.array(taskSchema).min(1),
  })
  .superRefine((room, ctx) => {
    if ((room.lab !== undefined) !== room.tools.includes('lab')) {
      ctx.addIssue({ code: 'custom', message: "l'outil « lab » et la section « lab » vont ensemble", path: ['lab'] });
    }
    const seen = new Set<string>();
    for (const [i, t] of room.tasks.entries()) {
      if (seen.has(t.key)) {
        ctx.addIssue({ code: 'custom', message: `clé de tâche dupliquée « ${t.key} »`, path: ['tasks', i, 'key'] });
      }
      seen.add(t.key);
    }
  });
export type RoomSpec = z.infer<typeof roomSchema>;

/* ---------- Cheat-sheets (content/cheatsheets/<id>.yaml) ---------- */

export const cheatsheetEntrySchema = z.object({
  /** Commande d'exemple ; les paramètres à remplacer s'écrivent <EN_MAJUSCULES>. */
  cmd: z.string().min(1).max(300),
  desc: z.string().min(1).max(400),
  /** Niveau : « base » = à connaître par cœur, « avance » = options utiles en mission. */
  level: z.enum(['base', 'avance']).default('base'),
});

export const cheatsheetSchema = z.object({
  id: slug,
  title: z.string().min(1),
  /** Nom du binaire (sert à relier la fiche aux commandes réellement tapées dans le terminal). */
  tool: z.string().regex(/^[a-z0-9._+-]+$/),
  /** Autres binaires couverts par la même fiche (ex. grep, sort, uniq). */
  aliases: z.array(z.string().regex(/^[a-z0-9._+-]+$/)).default([]),
  category: z.enum(CHEATSHEET_CATEGORIES),
  summary: z.string().min(1),
  /** Rappel déontologique / piège classique, affiché en tête de fiche. */
  caution: z.string().optional(),
  docs: z.string().url().optional(),
  entries: z.array(cheatsheetEntrySchema).min(1),
});
export type CheatsheetSpec = z.infer<typeof cheatsheetSchema>;
