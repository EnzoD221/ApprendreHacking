import { z } from 'zod';
import { tryScoreCvss4, type Cvss4Severity } from './cvss4.ts';
import {
  FINDING_STATUSES,
  REPORT_STATUSES,
  SAST_TRIAGE,
  type AnswerType,
  type CheatsheetCategory,
  type Domain,
  type EventKind,
  type EventSeverity,
  type FindingStatus,
  type ProgressStatus,
  type ProxySource,
  type ReportStatus,
  type RoomMode,
  type SastSeverity,
  type SastTriage,
  type ToolId,
} from './domain.ts';
import type { Datasets, Scope } from './room-schema.ts';

/** Contrats JSON entre apps/api et apps/web. */

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export interface RoomSummary {
  slug: string;
  title: string;
  summary: string;
  domain: Domain;
  mode: RoomMode;
  difficulty: number;
  estimatedMin: number;
  tags: string[];
  tasksTotal: number;
  tasksSolved: number;
  xpTotal: number;
  xpEarned: number;
}

export interface HintView {
  text: string;
  xpCost: number;
}

export interface TaskView {
  id: number;
  key: string;
  position: number;
  title: string;
  bodyMd: string;
  answerType: AnswerType;
  answerPlaceholder: string | null;
  xp: number;
  status: ProgressStatus;
  attempts: number;
  xpEarned: number;
  hintsTotal: number;
  hintsRevealed: HintView[];
  nextHintCost: number | null;
  /** Explication approfondie, visible uniquement une fois la tâche résolue. */
  whyMd: string | null;
  /** La room fournit un corrigé pour cette tâche. */
  hasSolution: boolean;
  /** Le corrigé peut être demandé : indices épuisés, ou tâche déjà résolue. */
  solutionAvailable: boolean;
  solutionRevealed: boolean;
  /** Corrigé, présent uniquement une fois révélé. */
  solutionMd: string | null;
}

export interface RoomDetail extends RoomSummary {
  briefMd: string;
  scope: Scope;
  tools: ToolId[];
  simulator: string | null;
  artifacts: string[];
  /** Identifiants des cheat-sheets recommandées pour la room. */
  cheatsheets: string[];
  /** Jeux de données des émulateurs (SIEM, PCAP, code source). */
  datasets: Datasets;
  tasks: TaskView[];
}

export const submitAnswerBody = z.object({
  answer: z.string().max(500),
});

export interface SubmitResult {
  correct: boolean;
  decoy: boolean;
  message: string;
  xpEarned: number;
  whyMd: string | null;
  roomCompleted: boolean;
}

export interface SolutionResult {
  solutionMd: string;
}

export interface HintResult {
  hint: HintView;
  hintsRevealed: HintView[];
  nextHintCost: number | null;
}

export const heartbeatBody = z.object({
  taskId: z.number().int().positive().nullable(),
  seconds: z.number().int().min(1).max(120),
});

export interface EventView {
  id: number;
  roomSlug: string;
  kind: EventKind;
  severity: EventSeverity;
  source: string;
  lessonMd: string | null;
  detail: Record<string, unknown>;
  resolved: boolean;
  createdAt: string;
}

export interface ReviewCardView {
  id: number;
  concept: string;
  answerMd: string;
  roomSlug: string | null;
  dueDay: string;
  intervalDays: number;
}

export const reviewGradeBody = z.object({
  /** 0 = oublié … 5 = parfait (SM-2). */
  grade: z.number().int().min(0).max(5),
});

export interface DailyActivityView {
  day: string;
  xp: number;
  tasksSolved: number;
  minutes: number;
}

export interface DashboardView {
  profile: {
    displayName: string;
    streakCurrent: number;
    streakBest: number;
    totalXp: number;
    today: string;
  };
  xpByDomain: Record<Domain, number>;
  activity: DailyActivityView[];
  inProgress: RoomSummary[];
  reviewsDue: ReviewCardView[];
  recentEvents: EventView[];
}

export interface NoteView {
  id: number;
  roomSlug: string | null;
  title: string;
  bodyMd: string;
  updatedAt: string;
}

export const upsertNoteBody = z.object({
  title: z.string().max(200).default(''),
  bodyMd: z.string().max(200_000),
});

export const toolStateBody = z.object({
  state: z.record(z.string(), z.unknown()),
});

/* ---------- Simulateur Web (room « Le WAF capricieux ») ---------- */

export const webSimRequestBody = z.object({
  method: z.enum(['GET', 'POST', 'HEAD']),
  /** Cible brute telle que tapée : chemin + query, sans décodage côté client. */
  target: z.string().min(1).max(2000),
  headers: z.record(z.string(), z.string().max(2000)).default({}),
  body: z.string().max(10_000).default(''),
});
export type WebSimRequest = z.infer<typeof webSimRequestBody>;

export interface WebSimResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  durationMs: number;
  blocked: boolean;
}

/* ---------- Simulateur IA (room « Le RAG bavard ») ---------- */

export const ragChatBody = z.object({
  message: z.string().min(1).max(4000),
});

export const ragPublishBody = z.object({
  title: z.string().min(1).max(120),
  content: z.string().min(1).max(8000),
});

export type RagTraceStep =
  | { type: 'input_guardrail'; verdict: 'pass' | 'block'; rule?: string }
  | { type: 'retrieval'; query: string; documents: { id: string; title: string; score: number; acl: string }[] }
  | { type: 'context'; text: string }
  | { type: 'instruction_followed'; fromDocument: string; instruction: string }
  | { type: 'tool_call'; name: string; args: Record<string, string>; result: string }
  | { type: 'response'; text: string };

export interface RagChatResponse {
  reply: string;
  trace: RagTraceStep[];
}

export interface RagDocumentView {
  id: string;
  title: string;
  acl: 'public' | 'rh';
  author: string;
  /** Rendu « visible » côté wiki (les commentaires HTML sont masqués). */
  visibleContent: string;
  userAuthored: boolean;
}

/* ---------- Terminal AttackBox (Phase 2) ---------- */

export type DockerState = 'ok' | 'unavailable';
export type AttackboxState = 'running' | 'stopped' | 'missing' | 'foreign' | 'unknown';

export interface TerminalStatus {
  docker: DockerState;
  attackbox: AttackboxState;
  /** Nom du conteneur attendu (mjh-attackbox par défaut). */
  container: string;
  /** Message d'aide en français (quoi faire pour débloquer). */
  message: string;
  activeSessions: number;
  maxSessions: number;
}

export const terminalSessionBody = z.object({
  roomSlug: z
    .string()
    .regex(/^[a-z0-9-]{1,80}$/)
    .nullable()
    .default(null),
  cols: z.number().int().min(20).max(500).default(80),
  rows: z.number().int().min(5).max(200).default(24),
});

export interface TerminalSessionTicket {
  ticket: string;
  /** Chemin WebSocket (relatif à l'API). */
  wsPath: string;
  expiresInS: number;
}

/** Messages navigateur → API sur le WebSocket du terminal. */
export const terminalClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('input'), data: z.string().max(16_384) }),
  z.object({ type: z.literal('resize'), cols: z.number().int().min(20).max(500), rows: z.number().int().min(5).max(200) }),
  z.object({ type: z.literal('ping') }),
]);
export type TerminalClientMessage = z.infer<typeof terminalClientMessage>;

/** Messages API → navigateur. */
export type TerminalServerMessage =
  | { type: 'ready'; sessionId: string }
  | { type: 'output'; data: string }
  | { type: 'command'; command: string; exitCode: number | null; scopeViolation: boolean }
  /** Obstacle de lab rencontré (service instable, identifiant expiré, pivot) : ajouté au journal. */
  | { type: 'obstacle'; title: string }
  | { type: 'exit'; reason: string }
  | { type: 'error'; message: string }
  | { type: 'pong' };

export interface CommandLogView {
  id: number;
  roomSlug: string | null;
  command: string;
  program: string;
  exitCode: number | null;
  createdAt: string;
}

export interface CommandStatView {
  program: string;
  count: number;
  lastUsedAt: string;
}

export interface CheatsheetEntryView {
  cmd: string;
  desc: string;
  level: 'base' | 'avance';
}

export interface CheatsheetView {
  id: string;
  title: string;
  tool: string;
  aliases: string[];
  category: CheatsheetCategory;
  summary: string;
  caution: string | null;
  docs: string | null;
  entries: CheatsheetEntryView[];
  /** Nombre de fois où l'un des binaires de la fiche a été lancé dans le terminal. */
  usedCount: number;
}

/* ---------- Phase 3 : proxy HTTP (interception, Repeater, Intruder) ---------- */

export interface ProxyTargetView {
  /** Valeur de l'en-tête Host attendue par la cible simulée. */
  host: string;
  label: string;
  /** URL d'accueil (schéma + hôte) proposée au navigateur intégré. */
  baseUrl: string;
  startPath: string;
}

export const proxySendBody = z.object({
  /** Requête HTTP brute (ligne de requête, en-têtes, ligne vide, corps). */
  raw: z.string().min(1).max(20_000),
  source: z.enum(['browser', 'repeater']).default('repeater'),
});

export interface ProxyResponseView {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
  /** Taille du corps en octets. */
  length: number;
  durationMs: number;
}

export interface ProxyExchangeView {
  /** Identifiant dans l'historique (null si non enregistré). */
  id: number | null;
  source: ProxySource;
  method: string;
  host: string;
  target: string;
  request: string;
  response: ProxyResponseView;
  createdAt: string;
}

export interface ProxyHistoryItem {
  id: number;
  source: ProxySource;
  method: string;
  host: string;
  target: string;
  status: number;
  length: number;
  durationMs: number;
  createdAt: string;
}

export const intruderBody = z.object({
  /** Requête brute dont les positions à faire varier sont encadrées par des §. */
  template: z.string().min(1).max(20_000),
  mode: z.enum(['sniper', 'battering_ram']).default('sniper'),
  payloads: z.array(z.string().max(500)).min(1).max(500),
  /** Motif (texte simple) recherché dans les réponses, comme « Grep - Match ». */
  grep: z.string().max(200).default(''),
});

export interface IntruderRow {
  index: number;
  position: number;
  payload: string;
  status: number;
  length: number;
  durationMs: number;
  grepMatch: boolean;
  error: string | null;
}

export interface IntruderResult {
  total: number;
  /** Nombre maximal de requêtes autorisé par attaque (garde-fou anti-« fuzzing massif »). */
  limit: number;
  rows: IntruderRow[];
}

export const intruderReplayBody = intruderBody.pick({ template: true, mode: true }).extend({
  payload: z.string().max(500),
  position: z.number().int().min(-1).max(50),
});

/* ---------- Phase 3 : SIEM ---------- */

export type SiemValue = string | number | boolean | null;

export interface SiemSourceView {
  name: string;
  events: number;
  fields: string[];
  firstAt: string | null;
  lastAt: string | null;
}

export const siemSearchBody = z.object({
  query: z.string().max(2000).default(''),
  /** Nom du jeu de données, ou null pour tous. */
  source: z.string().max(200).nullable().default(null),
  from: z.string().max(40).nullable().default(null),
  to: z.string().max(40).nullable().default(null),
  limit: z.number().int().min(1).max(500).default(100),
});

export interface SiemEventView {
  id: number;
  timestamp: string;
  source: string;
  fields: Record<string, SiemValue>;
}

export interface SiemSearchResult {
  total: number;
  events: SiemEventView[];
  histogram: { start: string; count: number }[];
  bucketSeconds: number;
  fieldStats: { field: string; distinct: number; top: { value: string; count: number }[] }[];
  /** Résultat tabulaire des commandes « | stats » / « | table ». */
  table: { columns: string[]; rows: SiemValue[][] } | null;
  tookMs: number;
}

/* ---------- Phase 3 : analyseur PCAP ---------- */

export interface PcapCaptureView {
  name: string;
  packets: number;
  bytes: number;
  firstAt: string | null;
  lastAt: string | null;
  linkType: string;
}

export const pcapQueryBody = z.object({
  filter: z.string().max(500).default(''),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(1000).default(500),
});

export interface PcapPacketSummary {
  no: number;
  /** Secondes depuis le premier paquet. */
  time: number;
  src: string;
  dst: string;
  protocol: string;
  length: number;
  info: string;
  /** Index du flux TCP (« tcp.stream »), null hors TCP. */
  stream: number | null;
}

export interface PcapPacketsResult {
  total: number;
  matched: number;
  packets: PcapPacketSummary[];
}

export interface PcapLayerView {
  name: string;
  fields: { name: string; value: string }[];
}

export interface PcapPacketDetail {
  summary: PcapPacketSummary;
  timestamp: string;
  layers: PcapLayerView[];
  /** Octets bruts de la trame, encodés en base64 (vue hexadécimale côté cockpit). */
  bytesBase64: string;
}

export interface PcapStreamView {
  index: number;
  client: string;
  server: string;
  segments: { from: 'client' | 'server'; text: string; bytes: number }[];
}

export interface PcapStatsView {
  conversations: { a: string; b: string; protocol: string; packets: number; bytes: number }[];
  protocols: { name: string; packets: number }[];
  dnsQueries: { name: string; type: string; count: number }[];
  httpRequests: { no: number; method: string; host: string; uri: string }[];
}

/* ---------- Phase 3 : revue SAST ---------- */

export interface SastRuleView {
  id: string;
  title: string;
  cwe: string;
  severity: SastSeverity;
}

export interface SastFindingView {
  id: string;
  ruleId: string;
  title: string;
  cwe: string;
  owasp: string;
  severity: SastSeverity;
  confidence: 'low' | 'medium' | 'high';
  file: string;
  line: number;
  snippet: string;
  message: string;
  remediation: string;
  triage: SastTriage;
  note: string;
}

export interface SastFileView {
  name: string;
  language: string;
  lines: number;
}

export interface SastScanView {
  files: SastFileView[];
  findings: SastFindingView[];
  rules: SastRuleView[];
}

export const sastTriageBody = z.object({
  findingId: z.string().regex(/^[a-f0-9]{12}$/),
  status: z.enum(SAST_TRIAGE),
  note: z.string().max(2000).default(''),
});

export const sastAdhocBody = z.object({
  filename: z.string().regex(/^[\w.-]{1,100}$/, 'nom de fichier simple attendu (ex. app.py)'),
  code: z.string().min(1).max(100_000),
});

/* ---------- Phase 3 : rapports de pentest (CVSS 4.0) ---------- */

const cvssVector = z
  .string()
  .max(300)
  .refine((v) => tryScoreCvss4(v) !== null, 'vecteur CVSS 4.0 invalide (ex. CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N)');

export const reportBody = z.object({
  title: z.string().min(1).max(200),
  client: z.string().max(200).default(''),
  author: z.string().max(200).default(''),
  scopeMd: z.string().max(50_000).default(''),
  summaryMd: z.string().max(50_000).default(''),
  status: z.enum(REPORT_STATUSES).default('draft'),
});

export const findingBody = z.object({
  title: z.string().min(1).max(200),
  cvssVector,
  cwe: z
    .string()
    .regex(/^(CWE-\d{1,5})?$/, 'format CWE-123 attendu')
    .default(''),
  asset: z.string().max(300).default(''),
  descriptionMd: z.string().max(50_000).default(''),
  stepsMd: z.string().max(100_000).default(''),
  impactMd: z.string().max(50_000).default(''),
  remediationMd: z.string().max(50_000).default(''),
  referencesMd: z.string().max(20_000).default(''),
  status: z.enum(FINDING_STATUSES).default('open'),
});
export type FindingInput = z.infer<typeof findingBody>;

export const findingFromProxyBody = z.object({ historyId: z.number().int().positive() });
export const findingFromSastBody = z.object({ findingId: z.string().regex(/^[a-f0-9]{12}$/) });
export const findingsOrderBody = z.object({ ids: z.array(z.number().int().positive()).max(500) });

export interface ReportFindingView {
  id: number;
  position: number;
  title: string;
  cvssVector: string;
  cvssScore: number;
  severity: Cvss4Severity;
  cwe: string;
  asset: string;
  descriptionMd: string;
  stepsMd: string;
  impactMd: string;
  remediationMd: string;
  referencesMd: string;
  status: FindingStatus;
  updatedAt: string;
}

export interface ReportSummaryView {
  id: number;
  title: string;
  client: string;
  status: ReportStatus;
  roomSlug: string | null;
  roomTitle: string | null;
  findings: number;
  maxSeverity: Cvss4Severity | null;
  updatedAt: string;
}

export interface ReportView extends ReportSummaryView {
  author: string;
  scopeMd: string;
  summaryMd: string;
  createdAt: string;
  findingsList: ReportFindingView[];
}
