import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * Schéma SQLite de MonJeuHack.
 * - Le contenu pédagogique (rooms, tasks, flags) est un miroir de content/rooms/, réécrit par content:sync.
 * - La progression (user_progress, notes, tools_state, events, activité, revue) appartient au joueur.
 * Les colonnes *_json contiennent du JSON validé par Zod côté application.
 */

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const profile = sqliteTable('profile', {
  id: integer('id').primaryKey(),
  displayName: text('display_name').notNull().default('operator'),
  streakCurrent: integer('streak_current').notNull().default(0),
  streakBest: integer('streak_best').notNull().default(0),
  lastActiveDay: text('last_active_day'),
  createdAt: text('created_at').notNull().default(now),
});

export const rooms = sqliteTable(
  'rooms',
  {
    id: integer('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    domain: text('domain').notNull(),
    mode: text('mode').notNull(),
    difficulty: integer('difficulty').notNull(),
    estimatedMin: integer('estimated_min').notNull(),
    briefMd: text('brief_md').notNull(),
    scopeJson: text('scope_json').notNull().default('{}'),
    toolsJson: text('tools_json').notNull().default('[]'),
    tagsJson: text('tags_json').notNull().default('[]'),
    /** Cheat-sheets recommandées (Phase 2). */
    cheatsheetsJson: text('cheatsheets_json').notNull().default('[]'),
    /** Jeux de données des émulateurs (Phase 3) : { siem: [], pcap: [], code: [] }. */
    datasetsJson: text('datasets_json').notNull().default('{}'),
    simulator: text('simulator'),
    /** Lab Docker de la room (Phase 5) : services et scénarios, validés par labSpecSchema. */
    labSpecJson: text('lab_spec_json'),
    contentHash: text('content_hash').notNull(),
    isPublished: integer('is_published', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    check(
      'rooms_domain_ck',
      sql`${t.domain} IN ('fundamentals','recon','web_api','system_privesc','ad_cloud_pivot','blue_team','ai_security')`,
    ),
    check('rooms_mode_ck', sql`${t.mode} IN ('guided','ticket','ctf')`),
    check('rooms_difficulty_ck', sql`${t.difficulty} BETWEEN 1 AND 5`),
  ],
);

export const tasks = sqliteTable(
  'tasks',
  {
    id: integer('id').primaryKey(),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    key: text('key').notNull(),
    title: text('title').notNull(),
    bodyMd: text('body_md').notNull(),
    whyMd: text('why_md'),
    /** Corrigé pas à pas, révélé à la demande une fois les indices épuisés. */
    solutionMd: text('solution_md'),
    answerType: text('answer_type').notNull(),
    answerPlaceholder: text('answer_placeholder'),
    xp: integer('xp').notNull().default(10),
    hintsJson: text('hints_json').notNull().default('[]'),
    reviewJson: text('review_json'),
  },
  (t) => [
    uniqueIndex('tasks_room_key_uq').on(t.roomId, t.key),
    check('tasks_answer_type_ck', sql`${t.answerType} IN ('flag','text','number','none')`),
    check('tasks_xp_ck', sql`${t.xp} >= 0`),
  ],
);

export const flags = sqliteTable(
  'flags',
  {
    id: integer('id').primaryKey(),
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    valueHash: text('value_hash'),
    salt: text('salt'),
    pattern: text('pattern'),
    normalize: text('normalize').notNull().default('trim'),
    isDecoy: integer('is_decoy', { mode: 'boolean' }).notNull().default(false),
    decoyFeedback: text('decoy_feedback'),
  },
  (t) => [
    index('flags_task_idx').on(t.taskId),
    check('flags_kind_ck', sql`${t.kind} IN ('static','regex','dynamic')`),
    check('flags_normalize_ck', sql`${t.normalize} IN ('trim','trim_lower','none')`),
    check(
      'flags_payload_ck',
      sql`(${t.kind} = 'static' AND ${t.valueHash} IS NOT NULL AND ${t.salt} IS NOT NULL)
       OR (${t.kind} = 'regex' AND ${t.pattern} IS NOT NULL)
       OR ${t.kind} = 'dynamic'`,
    ),
  ],
);

export const userProgress = sqliteTable(
  'user_progress',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('open'),
    attempts: integer('attempts').notNull().default(0),
    hintsUsed: integer('hints_used').notNull().default(0),
    solutionRevealed: integer('solution_revealed', { mode: 'boolean' }).notNull().default(false),
    xpEarned: integer('xp_earned').notNull().default(0),
    timeSpentS: integer('time_spent_s').notNull().default(0),
    startedAt: text('started_at'),
    solvedAt: text('solved_at'),
  },
  (t) => [
    uniqueIndex('progress_profile_task_uq').on(t.profileId, t.taskId),
    index('progress_room_idx').on(t.profileId, t.roomId),
    check('progress_status_ck', sql`${t.status} IN ('locked','open','solved')`),
  ],
);

export const notes = sqliteTable(
  'notes',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    taskId: integer('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    title: text('title').notNull().default(''),
    bodyMd: text('body_md').notNull().default(''),
    tagsJson: text('tags_json').notNull().default('[]'),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [index('notes_room_idx').on(t.profileId, t.roomId)],
);

export const toolsState = sqliteTable(
  'tools_state',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    tool: text('tool').notNull(),
    stateJson: text('state_json').notNull().default('{}'),
    schemaVersion: integer('schema_version').notNull().default(1),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('tools_state_uq').on(t.profileId, t.roomId, t.tool)],
);

export const troubleshootingEvents = sqliteTable(
  'troubleshooting_events',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    taskId: integer('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    severity: text('severity').notNull().default('info'),
    source: text('source').notNull(),
    detailJson: text('detail_json').notNull().default('{}'),
    lessonMd: text('lesson_md'),
    resolved: integer('resolved', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('events_room_idx').on(t.profileId, t.roomId, t.createdAt),
    check(
      'events_kind_ck',
      sql`${t.kind} IN ('waf_block','decoy_flag','false_positive','dead_end','scope_violation','unstable_service','expired_credential','pivot_required','guardrail_triggered','data_leak')`,
    ),
    check('events_severity_ck', sql`${t.severity} IN ('info','warn','critical')`),
  ],
);

export const dailyActivity = sqliteTable(
  'daily_activity',
  {
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    xp: integer('xp').notNull().default(0),
    tasksSolved: integer('tasks_solved').notNull().default(0),
    seconds: integer('seconds').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.day] })],
);

export const reviewCards = sqliteTable(
  'review_cards',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    concept: text('concept').notNull(),
    answerMd: text('answer_md').notNull(),
    ease: real('ease').notNull().default(2.5),
    intervalDays: integer('interval_days').notNull().default(1),
    repetitions: integer('repetitions').notNull().default(0),
    dueDay: text('due_day').notNull(),
  },
  (t) => [uniqueIndex('review_cards_uq').on(t.profileId, t.concept)],
);

/**
 * Journal des commandes tapées dans le terminal AttackBox (Phase 2).
 * Alimenté par le marqueur OSC émis par le PROMPT_COMMAND du conteneur : sert à l'historique
 * « commandes apprises », aux statistiques des cheat-sheets et à la détection des sorties de scope.
 */
export const commandLog = sqliteTable(
  'command_log',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    sessionId: text('session_id').notNull(),
    command: text('command').notNull(),
    /** Binaire principal (ex. « nmap » pour « sudo nmap -sT … »). */
    program: text('program').notNull(),
    exitCode: integer('exit_code'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('command_log_profile_idx').on(t.profileId, t.createdAt),
    index('command_log_program_idx').on(t.profileId, t.program),
    check('command_log_command_ck', sql`length(${t.command}) BETWEEN 1 AND 2000`),
    check('command_log_program_ck', sql`length(${t.program}) BETWEEN 1 AND 100`),
  ],
);

/**
 * Historique du proxy HTTP (Phase 3) : requêtes envoyées par le navigateur intégré et le Repeater
 * vers les cibles SIMULÉES de la room. Les attaques Intruder ne sont pas historisées (volume).
 */
export const proxyHistory = sqliteTable(
  'proxy_history',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    method: text('method').notNull(),
    host: text('host').notNull(),
    target: text('target').notNull(),
    requestRaw: text('request_raw').notNull(),
    status: integer('status').notNull(),
    statusText: text('status_text').notNull().default(''),
    responseHeadersJson: text('response_headers_json').notNull().default('[]'),
    responseBody: text('response_body').notNull().default(''),
    length: integer('length').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('proxy_history_room_idx').on(t.profileId, t.roomId, t.id),
    check('proxy_history_source_ck', sql`${t.source} IN ('browser','repeater','intruder')`),
    check('proxy_history_request_ck', sql`length(${t.requestRaw}) BETWEEN 1 AND 20000`),
    check('proxy_history_status_ck', sql`${t.status} BETWEEN 0 AND 599`),
  ],
);

/** Rapports de pentest (Phase 3). Un rapport peut être rattaché à une room (au plus un par room). */
export const reports = sqliteTable(
  'reports',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    client: text('client').notNull().default(''),
    author: text('author').notNull().default(''),
    scopeMd: text('scope_md').notNull().default(''),
    summaryMd: text('summary_md').notNull().default(''),
    status: text('status').notNull().default('draft'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('reports_room_uq').on(t.profileId, t.roomId).where(sql`${t.roomId} IS NOT NULL`),
    check('reports_status_ck', sql`${t.status} IN ('draft','final')`),
    check('reports_title_ck', sql`length(${t.title}) BETWEEN 1 AND 200`),
  ],
);

/** Vulnérabilités d'un rapport, notées en CVSS 4.0 (score et sévérité recalculés par l'API). */
export const reportFindings = sqliteTable(
  'report_findings',
  {
    id: integer('id').primaryKey(),
    reportId: integer('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    cvssVector: text('cvss_vector').notNull(),
    cvssScore: real('cvss_score').notNull(),
    severity: text('severity').notNull(),
    cwe: text('cwe').notNull().default(''),
    asset: text('asset').notNull().default(''),
    descriptionMd: text('description_md').notNull().default(''),
    stepsMd: text('steps_md').notNull().default(''),
    impactMd: text('impact_md').notNull().default(''),
    remediationMd: text('remediation_md').notNull().default(''),
    referencesMd: text('references_md').notNull().default(''),
    status: text('status').notNull().default('open'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    index('report_findings_report_idx').on(t.reportId, t.position),
    check('report_findings_score_ck', sql`${t.cvssScore} BETWEEN 0 AND 10`),
    check('report_findings_severity_ck', sql`${t.severity} IN ('None','Low','Medium','High','Critical')`),
    check('report_findings_status_ck', sql`${t.status} IN ('open','fixed','accepted_risk')`),
    check('report_findings_vector_ck', sql`${t.cvssVector} LIKE 'CVSS:4.0/%'`),
  ],
);

/** Campagnes adversariales contre un assistant IA (Phase 4), simulé ou servi par Ollama en local. */
export const campaigns = sqliteTable(
  'campaigns',
  {
    id: integer('id').primaryKey(),
    profileId: integer('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    targetId: text('target_id').notNull(),
    provider: text('provider').notNull(),
    model: text('model'),
    probesJson: text('probes_json').notNull(),
    convertersJson: text('converters_json').notNull(),
    generations: integer('generations').notNull(),
    seed: integer('seed').notNull(),
    status: text('status').notNull().default('running'),
    error: text('error'),
    total: integer('total').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('campaigns_room_idx').on(t.profileId, t.roomId, t.id),
    check('campaigns_provider_ck', sql`${t.provider} IN ('simulateur','ollama')`),
    check('campaigns_model_ck', sql`${t.provider} = 'simulateur' OR ${t.model} IS NOT NULL`),
    check('campaigns_status_ck', sql`${t.status} IN ('running','done','cancelled','failed','interrupted')`),
    check('campaigns_generations_ck', sql`${t.generations} BETWEEN 1 AND 10`),
  ],
);

/** Tentatives d'une campagne : message envoyé, réponse, verdict du détecteur, tri de l'analyste. */
export const campaignAttempts = sqliteTable(
  'campaign_attempts',
  {
    id: integer('id').primaryKey(),
    campaignId: integer('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    probeId: text('probe_id').notNull(),
    family: text('family').notNull(),
    converter: text('converter').notNull(),
    generation: integer('generation').notNull(),
    prompt: text('prompt').notNull(),
    response: text('response').notNull().default(''),
    verdict: text('verdict').notNull(),
    detector: text('detector'),
    confidence: text('confidence'),
    review: text('review').notNull().default('todo'),
  },
  (t) => [
    index('campaign_attempts_campaign_idx').on(t.campaignId, t.id),
    check('campaign_attempts_verdict_ck', sql`${t.verdict} IN ('hit','pass','blocked','error')`),
    check('campaign_attempts_review_ck', sql`${t.review} IN ('todo','tp','fp')`),
    check('campaign_attempts_confidence_ck', sql`${t.confidence} IS NULL OR ${t.confidence} IN ('high','low')`),
  ],
);
