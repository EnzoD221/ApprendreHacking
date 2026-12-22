/** Valeurs partagées entre la base, l'API, le contenu et le front. */

export const DOMAINS = [
  'fundamentals',
  'recon',
  'web_api',
  'system_privesc',
  'ad_cloud_pivot',
  'blue_team',
  'ai_security',
] as const;
export type Domain = (typeof DOMAINS)[number];

export const DOMAIN_LABELS: Record<Domain, string> = {
  fundamentals: 'Fondamentaux Réseau & Linux',
  recon: 'Reconnaissance & Énumération',
  web_api: 'Exploitation Web & API',
  system_privesc: 'Système & Privilege Escalation',
  ad_cloud_pivot: 'Active Directory, Cloud & Pivot',
  blue_team: 'Blue Team, SOC & Forensique',
  ai_security: 'Sécurité IA (2026)',
};

export const ROOM_MODES = ['guided', 'ticket', 'ctf'] as const;
export type RoomMode = (typeof ROOM_MODES)[number];

export const ROOM_MODE_LABELS: Record<RoomMode, string> = {
  guided: 'Défi guidé',
  ticket: "Ticket d'entreprise",
  ctf: 'Boîte noire (CTF)',
};

export const ANSWER_TYPES = ['flag', 'text', 'number', 'none'] as const;
export type AnswerType = (typeof ANSWER_TYPES)[number];

export const FLAG_KINDS = ['static', 'regex', 'dynamic'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

export const NORMALIZERS = ['trim', 'trim_lower', 'none'] as const;
export type Normalizer = (typeof NORMALIZERS)[number];

export const TOOLS = [
  'artifacts',
  'web_console',
  'ai_chat',
  'terminal',
  'cheatsheet',
  // Phase 3 : émulateurs d'outils professionnels
  'http_proxy',
  'siem',
  'pcap',
  'sast',
  'report',
  // Phase 4 : sécurité IA et graphe Active Directory
  'agent_trace',
  'campaign',
  'ad_graph',
  // Phase 5 : labs Docker pilotés depuis le cockpit
  'lab',
] as const;
export type ToolId = (typeof TOOLS)[number];

export const TOOL_LABELS: Record<ToolId, string> = {
  artifacts: 'Artefacts',
  web_console: 'Console Web',
  ai_chat: 'Assistant IA de lab',
  terminal: 'Terminal Kali',
  cheatsheet: 'Cheat-sheet',
  http_proxy: 'Proxy HTTP',
  siem: 'SIEM',
  pcap: 'Analyseur PCAP',
  sast: 'Revue SAST',
  report: 'Rapport',
  agent_trace: "Traces d'agent",
  campaign: 'Campagne IA',
  ad_graph: 'Graphe AD',
  lab: 'Lab Docker',
};

/** Outils proposés dans toutes les rooms, en plus de ceux déclarés par room.yaml. */
export const UNIVERSAL_TOOLS: readonly ToolId[] = ['terminal', 'cheatsheet', 'report'];

export const EVENT_KINDS = [
  'waf_block',
  'decoy_flag',
  'false_positive',
  'dead_end',
  'scope_violation',
  'unstable_service',
  'expired_credential',
  'pivot_required',
  'guardrail_triggered',
  'data_leak',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_SEVERITIES = ['info', 'warn', 'critical'] as const;
export type EventSeverity = (typeof EVENT_SEVERITIES)[number];

export const PROGRESS_STATUSES = ['locked', 'open', 'solved'] as const;
export type ProgressStatus = (typeof PROGRESS_STATUSES)[number];

/** Catégories des cheat-sheets (content/cheatsheets/*.yaml). */
export const CHEATSHEET_CATEGORIES = ['systeme', 'texte', 'reseau', 'recon', 'web', 'encodage', 'acces'] as const;
export type CheatsheetCategory = (typeof CHEATSHEET_CATEGORIES)[number];

export const CHEATSHEET_CATEGORY_LABELS: Record<CheatsheetCategory, string> = {
  systeme: 'Système & fichiers',
  texte: 'Traitement de texte',
  reseau: 'Réseau',
  recon: 'Reconnaissance',
  web: 'Web & HTTP',
  encodage: 'Encodage',
  acces: 'Accès distant',
};

/* ---------- Phase 3 : rapports et SAST ---------- */

export const REPORT_STATUSES = ['draft', 'final'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = { draft: 'Brouillon', final: 'Final' };

export const FINDING_STATUSES = ['open', 'fixed', 'accepted_risk'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];
export const FINDING_STATUS_LABELS: Record<FindingStatus, string> = {
  open: 'Ouvert',
  fixed: 'Corrigé',
  accepted_risk: 'Risque accepté',
};

export const SAST_SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'] as const;
export type SastSeverity = (typeof SAST_SEVERITIES)[number];

export const SAST_TRIAGE = ['todo', 'tp', 'fp'] as const;
export type SastTriage = (typeof SAST_TRIAGE)[number];
export const SAST_TRIAGE_LABELS: Record<SastTriage, string> = { todo: 'À trier', tp: 'Vrai positif', fp: 'Faux positif' };

export const PROXY_SOURCES = ['browser', 'repeater', 'intruder'] as const;
export type ProxySource = (typeof PROXY_SOURCES)[number];
