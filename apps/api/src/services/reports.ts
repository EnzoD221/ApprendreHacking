import { and, asc, desc, eq, max } from 'drizzle-orm';
import { reportFindings, reports, rooms } from '@mjh/db';
import {
  CVSS4_SEVERITY_LABELS,
  FINDING_STATUS_LABELS,
  REPORT_STATUS_LABELS,
  scopeSchema,
  scoreCvss4,
  type Cvss4Severity,
  type FindingInput,
  type FindingStatus,
  type ReportFindingView,
  type ReportStatus,
  type ReportSummaryView,
  type ReportView,
} from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { badRequest, notFound } from '../errors.ts';
import { getRoomBySlug } from './progress.ts';

type ReportRow = typeof reports.$inferSelect;
type FindingRow = typeof reportFindings.$inferSelect;

const SEVERITY_ORDER: Cvss4Severity[] = ['None', 'Low', 'Medium', 'High', 'Critical'];

/** Vecteur neutre (score 0) utilisé pour un finding créé depuis un outil : à évaluer par l'apprenant. */
export const DRAFT_VECTOR = 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N';

export interface ReportInput {
  title: string;
  client: string;
  author: string;
  scopeMd: string;
  summaryMd: string;
  status: ReportStatus;
}

function toFindingView(f: FindingRow): ReportFindingView {
  return {
    id: f.id,
    position: f.position,
    title: f.title,
    cvssVector: f.cvssVector,
    cvssScore: f.cvssScore,
    severity: f.severity as Cvss4Severity,
    cwe: f.cwe,
    asset: f.asset,
    descriptionMd: f.descriptionMd,
    stepsMd: f.stepsMd,
    impactMd: f.impactMd,
    remediationMd: f.remediationMd,
    referencesMd: f.referencesMd,
    status: f.status as FindingStatus,
    updatedAt: f.updatedAt,
  };
}

function findingsOf(ctx: AppContext, reportId: number): FindingRow[] {
  return ctx.db
    .select()
    .from(reportFindings)
    .where(eq(reportFindings.reportId, reportId))
    .orderBy(asc(reportFindings.position), asc(reportFindings.id))
    .all();
}

function maxSeverity(list: { severity: string }[]): Cvss4Severity | null {
  if (list.length === 0) return null;
  return list.reduce<Cvss4Severity>((acc, f) => {
    const s = f.severity as Cvss4Severity;
    return SEVERITY_ORDER.indexOf(s) > SEVERITY_ORDER.indexOf(acc) ? s : acc;
  }, 'None');
}

function roomInfo(
  ctx: AppContext,
  roomId: number | null,
): { slug: string | null; title: string | null } {
  if (roomId === null) return { slug: null, title: null };
  const r = ctx.db
    .select({ slug: rooms.slug, title: rooms.title })
    .from(rooms)
    .where(eq(rooms.id, roomId))
    .get();
  return { slug: r?.slug ?? null, title: r?.title ?? null };
}

function toSummary(ctx: AppContext, r: ReportRow, list: FindingRow[]): ReportSummaryView {
  const room = roomInfo(ctx, r.roomId);
  return {
    id: r.id,
    title: r.title,
    client: r.client,
    status: r.status as ReportStatus,
    roomSlug: room.slug,
    roomTitle: room.title,
    findings: list.length,
    maxSeverity: maxSeverity(list),
    updatedAt: r.updatedAt,
  };
}

function getRow(ctx: AppContext, id: number): ReportRow {
  const r = ctx.db
    .select()
    .from(reports)
    .where(and(eq(reports.id, id), eq(reports.profileId, ctx.profileId)))
    .get();
  if (!r) throw notFound('Rapport');
  return r;
}

export function listReports(ctx: AppContext): ReportSummaryView[] {
  return ctx.db
    .select()
    .from(reports)
    .where(eq(reports.profileId, ctx.profileId))
    .orderBy(desc(reports.updatedAt))
    .all()
    .map((r) => toSummary(ctx, r, findingsOf(ctx, r.id)));
}

export function getReport(ctx: AppContext, id: number): ReportView {
  const r = getRow(ctx, id);
  const list = findingsOf(ctx, r.id);
  return {
    ...toSummary(ctx, r, list),
    author: r.author,
    scopeMd: r.scopeMd,
    summaryMd: r.summaryMd,
    createdAt: r.createdAt,
    findingsList: list.map(toFindingView),
  };
}

export function createReport(
  ctx: AppContext,
  input: ReportInput,
  roomId: number | null = null,
): ReportView {
  const now = ctx.clock().toISOString();
  const id = ctx.db
    .insert(reports)
    .values({ profileId: ctx.profileId, roomId, ...input, createdAt: now, updatedAt: now })
    .returning({ id: reports.id })
    .get().id;
  return getReport(ctx, id);
}

export function updateReport(ctx: AppContext, id: number, input: ReportInput): ReportView {
  getRow(ctx, id);
  ctx.db
    .update(reports)
    .set({ ...input, updatedAt: ctx.clock().toISOString() })
    .where(eq(reports.id, id))
    .run();
  return getReport(ctx, id);
}

export function deleteReport(ctx: AppContext, id: number): void {
  getRow(ctx, id);
  ctx.db.delete(reports).where(eq(reports.id, id)).run();
}

/** Rapport de la room (créé à la première ouverture, pré-rempli avec le périmètre). */
export function roomReport(ctx: AppContext, slug: string): ReportView {
  const room = getRoomBySlug(ctx, slug);
  const existing = ctx.db
    .select({ id: reports.id })
    .from(reports)
    .where(and(eq(reports.profileId, ctx.profileId), eq(reports.roomId, room.id)))
    .get();
  if (existing) return getReport(ctx, existing.id);
  const scope = scopeSchema.parse(JSON.parse(room.scopeJson));
  const scopeMd = [
    ...scope.in.map((s) => `- ✅ Autorisé : ${s}`),
    ...scope.out.map((s) => `- ⛔ Exclu : ${s}`),
    ...(scope.rules.length
      ? ['', '**Règles d’engagement**', ...scope.rules.map((r) => `- ${r}`)]
      : []),
  ].join('\n');
  return createReport(
    ctx,
    {
      title: `Rapport — ${room.title}`,
      client: '',
      author: '',
      scopeMd,
      summaryMd: '',
      status: 'draft',
    },
    room.id,
  );
}

function touch(ctx: AppContext, reportId: number): void {
  ctx.db
    .update(reports)
    .set({ updatedAt: ctx.clock().toISOString() })
    .where(eq(reports.id, reportId))
    .run();
}

function scored(input: FindingInput) {
  const cvss = scoreCvss4(input.cvssVector);
  return { ...input, cvssVector: cvss.vector, cvssScore: cvss.score, severity: cvss.severity };
}

export function addFinding(
  ctx: AppContext,
  reportId: number,
  input: FindingInput,
): ReportFindingView {
  getRow(ctx, reportId);
  const pos =
    ctx.db
      .select({ m: max(reportFindings.position) })
      .from(reportFindings)
      .where(eq(reportFindings.reportId, reportId))
      .get()?.m ?? 0;
  const now = ctx.clock().toISOString();
  const row = ctx.db
    .insert(reportFindings)
    .values({ reportId, position: pos + 1, ...scored(input), createdAt: now, updatedAt: now })
    .returning()
    .get();
  touch(ctx, reportId);
  return toFindingView(row);
}

function getFinding(ctx: AppContext, reportId: number, findingId: number): FindingRow {
  getRow(ctx, reportId);
  const f = ctx.db
    .select()
    .from(reportFindings)
    .where(and(eq(reportFindings.id, findingId), eq(reportFindings.reportId, reportId)))
    .get();
  if (!f) throw notFound('Vulnérabilité');
  return f;
}

export function updateFinding(
  ctx: AppContext,
  reportId: number,
  findingId: number,
  input: FindingInput,
): ReportFindingView {
  getFinding(ctx, reportId, findingId);
  const row = ctx.db
    .update(reportFindings)
    .set({ ...scored(input), updatedAt: ctx.clock().toISOString() })
    .where(eq(reportFindings.id, findingId))
    .returning()
    .get();
  touch(ctx, reportId);
  return toFindingView(row);
}

export function deleteFinding(ctx: AppContext, reportId: number, findingId: number): void {
  getFinding(ctx, reportId, findingId);
  ctx.db.delete(reportFindings).where(eq(reportFindings.id, findingId)).run();
  touch(ctx, reportId);
}

export function reorderFindings(ctx: AppContext, reportId: number, ids: number[]): ReportView {
  const current = findingsOf(ctx, reportId);
  const known = new Set(current.map((f) => f.id));
  if (
    ids.length !== current.length ||
    ids.some((id) => !known.has(id)) ||
    new Set(ids).size !== ids.length
  ) {
    throw badRequest("L'ordre doit contenir exactement les vulnérabilités du rapport.");
  }
  ctx.db.transaction((tx) => {
    ids.forEach((id, i) =>
      tx
        .update(reportFindings)
        .set({ position: i + 1 })
        .where(eq(reportFindings.id, id))
        .run(),
    );
  });
  touch(ctx, reportId);
  return getReport(ctx, reportId);
}

/** Vulnérabilités d'une room, tous rapports confondus (utilisé par les validateurs de tâches). */
export function roomFindings(ctx: AppContext, roomSlug: string): ReportFindingView[] {
  const room = ctx.db.select({ id: rooms.id }).from(rooms).where(eq(rooms.slug, roomSlug)).get();
  if (!room) return [];
  const rows = ctx.db
    .select({ f: reportFindings })
    .from(reportFindings)
    .innerJoin(reports, eq(reports.id, reportFindings.reportId))
    .where(and(eq(reports.profileId, ctx.profileId), eq(reports.roomId, room.id)))
    .all();
  return rows.map((r) => toFindingView(r.f));
}

/* ---------- Export Markdown ---------- */

function section(title: string, body: string): string {
  return body.trim() ? `#### ${title}\n\n${body.trim()}\n` : '';
}

export function reportToMarkdown(r: ReportView): string {
  const counts = SEVERITY_ORDER.slice()
    .reverse()
    .map((s) => ({ s, n: r.findingsList.filter((f) => f.severity === s).length }))
    .filter((x) => x.n > 0);
  const lines: string[] = [
    `# ${r.title}`,
    '',
    `| | |`,
    `|---|---|`,
    `| Client | ${r.client || '—'} |`,
    `| Auteur | ${r.author || '—'} |`,
    `| Statut | ${REPORT_STATUS_LABELS[r.status]} |`,
    `| Date | ${r.updatedAt.slice(0, 10)} |`,
    `| Notation | CVSS 4.0 (FIRST) |`,
    '',
    '## Synthèse',
    '',
    r.summaryMd.trim() || '_À rédiger._',
    '',
    counts.length
      ? `**${r.findingsList.length} vulnérabilité(s)** : ${counts.map((c) => `${c.n} ${CVSS4_SEVERITY_LABELS[c.s].toLowerCase()}`).join(', ')}.`
      : 'Aucune vulnérabilité consignée.',
    '',
    '## Périmètre',
    '',
    r.scopeMd.trim() || '_Non précisé._',
    '',
    '## Tableau récapitulatif',
    '',
    '| # | Vulnérabilité | Sévérité | Score | CWE | Statut |',
    '|---|---|---|---|---|---|',
    ...r.findingsList.map(
      (f, i) =>
        `| ${i + 1} | ${f.title.replace(/\|/g, '\\|')} | ${CVSS4_SEVERITY_LABELS[f.severity]} | ${f.cvssScore.toFixed(1)} | ${f.cwe || '—'} | ${FINDING_STATUS_LABELS[f.status]} |`,
    ),
    '',
    '## Détail des vulnérabilités',
    '',
  ];
  r.findingsList.forEach((f, i) => {
    lines.push(
      `### ${i + 1}. ${f.title}`,
      '',
      `- **Sévérité** : ${CVSS4_SEVERITY_LABELS[f.severity]} (${f.cvssScore.toFixed(1)})`,
      `- **Vecteur** : \`${f.cvssVector}\``,
      ...(f.cwe ? [`- **CWE** : ${f.cwe}`] : []),
      ...(f.asset ? [`- **Actif concerné** : ${f.asset}`] : []),
      `- **Statut** : ${FINDING_STATUS_LABELS[f.status]}`,
      '',
      section('Description', f.descriptionMd),
      section('Étapes de reproduction (preuve)', f.stepsMd),
      section('Impact', f.impactMd),
      section('Recommandations', f.remediationMd),
      section('Références', f.referencesMd),
    );
  });
  lines.push(
    '---',
    '',
    '_Rapport généré par MonJeuHack (environnement d’entraînement local, données fictives)._',
    '',
  );
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}
