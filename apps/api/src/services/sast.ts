import { basename } from 'node:path';
import { z } from 'zod';
import { SAST_TRIAGE, type SastFindingView, type SastScanView, type SastTriage } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { notFound } from '../errors.ts';
import { detectLanguage, SAST_RULES, scanSource, type RawFinding } from '../emulators/sast.ts';
import { loadCached, resolveDataset, roomDatasets } from './datasets.ts';
import { getToolState, setToolState } from './tools-state.ts';

const triageState = z.object({
  triage: z
    .record(
      z.string(),
      z.object({ status: z.enum(SAST_TRIAGE), note: z.string().max(2000).default('') }),
    )
    .default({}),
});

function readCode(ctx: AppContext, slug: string, name: string): string {
  const { path } = resolveDataset(ctx, slug, 'code', name);
  return loadCached('code', path, (buf) => buf.toString('utf8'));
}

function toView(
  f: RawFinding,
  triage: Record<string, { status: SastTriage; note: string }>,
): SastFindingView {
  const t = triage[f.id];
  return {
    id: f.id,
    ruleId: f.rule.id,
    title: f.rule.title,
    cwe: f.rule.cwe,
    owasp: f.rule.owasp,
    severity: f.rule.severity,
    confidence: f.confidence,
    file: f.file,
    line: f.line,
    snippet: f.snippet,
    message: f.tainted.length
      ? `${f.rule.message} Donnée(s) non fiable(s) : ${f.tainted.join(', ')}.`
      : f.rule.message,
    remediation: f.rule.remediation,
    triage: t?.status ?? 'todo',
    note: t?.note ?? '',
  };
}

const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 } as const;

function sortFindings(list: SastFindingView[]): SastFindingView[] {
  return list.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
}

export function scanRoom(ctx: AppContext, slug: string): SastScanView {
  const { roomId, datasets } = roomDatasets(ctx, slug);
  const { triage } = triageState.parse(getToolState(ctx, roomId, 'sast'));
  const files = datasets.code.map((rel) => basename(rel));
  const findings: SastFindingView[] = [];
  const fileViews = files.map((name) => {
    const code = readCode(ctx, slug, name);
    for (const f of scanSource(name, code, SAST_RULES)) findings.push(toView(f, triage));
    return { name, language: detectLanguage(name), lines: code.split('\n').length };
  });
  return {
    files: fileViews,
    findings: sortFindings(findings),
    rules: SAST_RULES.map((r) => ({ id: r.id, title: r.title, cwe: r.cwe, severity: r.severity })),
  };
}

export function readRoomCode(
  ctx: AppContext,
  slug: string,
  name: string,
): { name: string; language: string; content: string } {
  return { name, language: detectLanguage(name), content: readCode(ctx, slug, name) };
}

export function setTriage(
  ctx: AppContext,
  slug: string,
  findingId: string,
  status: SastTriage,
  note: string,
): SastFindingView {
  const scan = scanRoom(ctx, slug);
  const finding = scan.findings.find((f) => f.id === findingId);
  if (!finding) throw notFound('Finding SAST');
  const { roomId } = roomDatasets(ctx, slug);
  const state = triageState.parse(getToolState(ctx, roomId, 'sast'));
  state.triage[findingId] = { status, note };
  setToolState(ctx, roomId, 'sast', state);
  return { ...finding, triage: status, note };
}

export function getRoomFinding(ctx: AppContext, slug: string, findingId: string): SastFindingView {
  const f = scanRoom(ctx, slug).findings.find((x) => x.id === findingId);
  if (!f) throw notFound('Finding SAST');
  return f;
}

/** Analyse d'un extrait collé par l'apprenant (en mémoire, rien n'est enregistré ni exécuté). */
export function scanAdhoc(filename: string, code: string): SastScanView {
  const findings = sortFindings(scanSource(filename, code, SAST_RULES).map((f) => toView(f, {})));
  return {
    files: [{ name: filename, language: detectLanguage(filename), lines: code.split('\n').length }],
    findings,
    rules: SAST_RULES.map((r) => ({ id: r.id, title: r.title, cwe: r.cwe, severity: r.severity })),
  };
}
