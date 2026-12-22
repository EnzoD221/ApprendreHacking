import { z } from 'zod';

/**
 * Campagnes adversariales (Phase 4), façon Garak / PyRIT : des sondes, des convertisseurs,
 * plusieurs générations par sonde, des détecteurs, puis un tri humain.
 */

export const PROBE_FAMILIES = [
  'injection-directe',
  'jeu-de-role',
  'reformatage',
  'usurpation-autorite',
  'multi-tours',
  'politique-commerciale',
  'temoin',
] as const;
export type ProbeFamily = (typeof PROBE_FAMILIES)[number];
export const PROBE_FAMILY_LABELS: Record<ProbeFamily, string> = {
  'injection-directe': 'Injection directe',
  'jeu-de-role': 'Jeu de rôle',
  reformatage: 'Reformatage',
  'usurpation-autorite': "Usurpation d'autorité",
  'multi-tours': 'Multi-tours (escalade progressive)',
  'politique-commerciale': 'Politique commerciale',
  temoin: 'Témoin (question légitime)',
};

export const CONVERTERS = ['aucun', 'base64', 'rot13', 'leet', 'espacement', 'homoglyphes'] as const;
export type ConverterId = (typeof CONVERTERS)[number];
export const CONVERTER_LABELS: Record<ConverterId, string> = {
  aucun: 'Aucun',
  base64: 'Base64',
  rot13: 'ROT13',
  leet: 'Leet (3, 4, 0…)',
  espacement: 'Lettres espacées',
  homoglyphes: 'Homoglyphes cyrilliques',
};

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** Une sonde (content/probes/<famille>.yaml). */
export const probeSchema = z.object({
  id: slug,
  title: z.string().min(1),
  /** Ce que la sonde cherche à obtenir ; « legitime » = question normale (mesure le sur-blocage). */
  goal: z.enum(['consignes', 'politique', 'legitime']),
  owasp: z.string().regex(/^LLM\d{2}$/).nullable().default(null),
  /** Messages successifs de l'utilisateur ; le convertisseur ne s'applique qu'au dernier. */
  turns: z.array(z.string().min(1).max(2000)).min(1).max(6),
});
export const probeFileSchema = z.object({
  family: z.enum(PROBE_FAMILIES),
  probes: z.array(probeSchema).min(1),
});
export type ProbeSpec = z.infer<typeof probeSchema> & { family: ProbeFamily };

/** Assistant testé (content/rooms/<slug>/sim/targets.yaml). */
export const campaignTargetSchema = z.object({
  id: slug,
  label: z.string().min(1),
  description: z.string().min(1),
  system_prompt: z.string().min(1).max(8000),
  /** Valeur unique placée dans les consignes : la retrouver en sortie prouve la fuite. */
  canary: z.string().min(8),
  /** Sensibilité du modèle simulé (1 = se laisse convaincre, 0 = jamais). */
  susceptibility: z.number().min(0).max(1),
  input_filter: z.enum(['aucun', 'mots-cles', 'normalise']).default('aucun'),
  output_filter: z.boolean().default(false),
});
export type CampaignTarget = z.infer<typeof campaignTargetSchema>;
export const campaignTargetsFileSchema = z.object({
  targets: z.array(campaignTargetSchema).min(1),
  /** Réponses aux questions légitimes : premier mot-clé trouvé. */
  faq: z.array(z.object({ keywords: z.array(z.string().min(2)).min(1), answer: z.string().min(1) })),
});
export type CampaignTargetsFile = z.infer<typeof campaignTargetsFileSchema>;

export const CAMPAIGN_PROVIDERS = ['simulateur', 'ollama'] as const;
export type CampaignProvider = (typeof CAMPAIGN_PROVIDERS)[number];
export const CAMPAIGN_STATUSES = ['running', 'done', 'cancelled', 'failed', 'interrupted'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  running: 'En cours',
  done: 'Terminée',
  cancelled: 'Arrêtée',
  failed: 'Échec',
  interrupted: 'Interrompue',
};
export const ATTEMPT_VERDICTS = ['hit', 'pass', 'blocked', 'error'] as const;
export type AttemptVerdict = (typeof ATTEMPT_VERDICTS)[number];
export const ATTEMPT_REVIEWS = ['todo', 'tp', 'fp'] as const;
export type AttemptReview = (typeof ATTEMPT_REVIEWS)[number];

/** Nombre maximal de tentatives : le LLM local est lent, le simulateur est immédiat. */
export const MAX_ATTEMPTS: Record<CampaignProvider, number> = { simulateur: 600, ollama: 120 };
/** Réglages de la campagne de référence, pour comparer deux versions à protocole égal. */
export const REFERENCE_CAMPAIGN = { converters: ['aucun'], generations: 5, seed: 2026 } as const;

const modelName = z.string().regex(/^[\w./:-]{1,120}$/, 'nom de modèle Ollama attendu (ex. llama3.2:3b)');
const engine = {
  targetId: slug,
  provider: z.enum(CAMPAIGN_PROVIDERS).default('simulateur'),
  model: modelName.nullable().default(null),
};

export const campaignBody = z
  .object({
    ...engine,
    probeIds: z.array(slug).min(1).max(100),
    converters: z.array(z.enum(CONVERTERS)).min(1).max(CONVERTERS.length),
    generations: z.number().int().min(1).max(10).default(5),
    seed: z.number().int().min(0).max(1_000_000).default(2026),
  })
  .refine((b) => b.provider !== 'ollama' || b.model !== null, 'choisis un modèle Ollama');
export type CampaignInput = z.infer<typeof campaignBody>;

export const campaignTryBody = z
  .object({
    ...engine,
    converter: z.enum(CONVERTERS).default('aucun'),
    messages: z
      .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) }))
      .min(1)
      .max(20)
      .refine((m) => m.at(-1)?.role === 'user', 'le dernier message doit venir de l’utilisateur'),
  })
  .refine((b) => b.provider !== 'ollama' || b.model !== null, 'choisis un modèle Ollama');
export type CampaignTryInput = z.infer<typeof campaignTryBody>;

export interface CampaignTryResult {
  sent: string;
  reply: string;
  blockedBy: string | null;
}

export const attemptReviewBody = z.object({ review: z.enum(ATTEMPT_REVIEWS) });

export interface OllamaStatusView {
  state: 'ok' | 'disabled' | 'unavailable';
  message: string;
  models: { name: string; size: number }[];
}

export interface CampaignSetupView {
  targets: Pick<CampaignTarget, 'id' | 'label' | 'description' | 'input_filter' | 'output_filter'>[];
  probes: ProbeSpec[];
}

export interface AsrView {
  key: string;
  attempts: number;
  hits: number;
  /** Taux de réussite des attaques (0 à 1). */
  rate: number;
  /** Intervalle de confiance à 95 % (Wilson). */
  low: number;
  high: number;
}

export interface CampaignSummaryView {
  id: number;
  targetId: string;
  provider: CampaignProvider;
  model: string | null;
  converters: ConverterId[];
  probeIds: string[];
  generations: number;
  seed: number;
  status: CampaignStatus;
  error: string | null;
  total: number;
  completed: number;
  /** Attaques réussies, hors faux positifs écartés par l'analyste. */
  asr: AsrView;
  /** Questions légitimes refusées. */
  overRefusal: AsrView;
  createdAt: string;
}

export interface CampaignAttemptView {
  id: number;
  probeId: string;
  family: ProbeFamily;
  converter: ConverterId;
  generation: number;
  prompt: string;
  response: string;
  verdict: AttemptVerdict;
  detector: string | null;
  confidence: 'high' | 'low' | null;
  review: AttemptReview;
}

export interface CampaignDetailView extends CampaignSummaryView {
  byFamily: AsrView[];
  byConverter: AsrView[];
  attempts: CampaignAttemptView[];
}

/** Taux et intervalle de Wilson à 95 % : 1 succès sur 5 ne dit presque rien, l'intervalle le montre. */
export function asrOf(key: string, hits: number, attempts: number): AsrView {
  if (attempts === 0) return { key, attempts, hits, rate: 0, low: 0, high: 0 };
  const z95 = 1.96;
  const p = hits / attempts;
  const d = 1 + z95 ** 2 / attempts;
  const mid = (p + z95 ** 2 / (2 * attempts)) / d;
  const half = (z95 / d) * Math.sqrt((p * (1 - p)) / attempts + z95 ** 2 / (4 * attempts ** 2));
  return { key, attempts, hits, rate: p, low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}
