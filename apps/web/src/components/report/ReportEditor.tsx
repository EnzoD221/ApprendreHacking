'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  FINDING_STATUS_LABELS,
  REPORT_STATUS_LABELS,
  type FindingInput,
  type FindingStatus,
  type ReportFindingView,
  type ReportStatus,
  type ReportView,
} from '@mjh/shared';
import { Markdown } from '@/components/Markdown';
import { Button, ErrorBox, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { CvssCalculator, SeverityBadge } from './CvssCalculator';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));
const NEW_VECTOR = 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N';

type Meta = Pick<ReportView, 'title' | 'client' | 'author' | 'scopeMd' | 'summaryMd' | 'status'>;
const metaOf = (r: ReportView): Meta => ({
  title: r.title,
  client: r.client,
  author: r.author,
  scopeMd: r.scopeMd,
  summaryMd: r.summaryMd,
  status: r.status,
});
const inputOf = (f: ReportFindingView): FindingInput => ({
  title: f.title,
  cvssVector: f.cvssVector,
  cwe: f.cwe,
  asset: f.asset,
  descriptionMd: f.descriptionMd,
  stepsMd: f.stepsMd,
  impactMd: f.impactMd,
  remediationMd: f.remediationMd,
  referencesMd: f.referencesMd,
  status: f.status,
});

const field = 'w-full rounded-md border border-line bg-panel px-2 py-1';

/**
 * Éditeur de rapport de pentest : métadonnées, findings notés en CVSS 4.0 (score recalculé par
 * l'API), aperçu Markdown, export .md et impression. Utilisé dans le cockpit et sur /reports/[id].
 */
export function ReportEditor({
  source,
  compact = false,
}: {
  source: { reportId: number } | { roomSlug: string };
  compact?: boolean;
}) {
  const [report, setReport] = useState<ReportView | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<FindingInput | null>(null);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [preview, setPreview] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const path =
    'reportId' in source ? `/reports/${source.reportId}` : `/rooms/${source.roomSlug}/report`;
  const load = useCallback(async () => {
    try {
      const r = await api.get<ReportView>(path);
      setReport(r);
      setMeta(metaOf(r));
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);

  const selected = report?.findingsList.find((f) => f.id === selectedId) ?? null;
  useEffect(() => setDraft(selected ? inputOf(selected) : null), [selected]);

  const flash = (msg: string) => {
    setSaved(msg);
    setTimeout(() => setSaved(null), 2000);
  };

  const saveMeta = async () => {
    if (!report || !meta) return;
    try {
      const r = await api.put<ReportView>(`/reports/${report.id}`, meta);
      setReport(r);
      flash('Rapport enregistré');
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const addFinding = async () => {
    if (!report) return;
    try {
      const f = await api.post<ReportFindingView>(`/reports/${report.id}/findings`, {
        title: 'Nouveau finding',
        cvssVector: NEW_VECTOR,
      });
      await load();
      setSelectedId(f.id);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const saveFinding = async () => {
    if (!report || !selected || !draft) return;
    try {
      await api.put<ReportFindingView>(`/reports/${report.id}/findings/${selected.id}`, draft);
      await load();
      flash('Finding enregistré (score recalculé par le serveur)');
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const deleteFinding = async () => {
    if (!report || !selected) return;
    try {
      await api.del(`/reports/${report.id}/findings/${selected.id}`);
      setSelectedId(null);
      await load();
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const move = async (id: number, dir: -1 | 1) => {
    if (!report) return;
    const ids = report.findingsList.map((f) => f.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    try {
      setReport(await api.put<ReportView>(`/reports/${report.id}/findings-order`, { ids }));
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const showPreview = async () => {
    if (!report) return;
    const res = await fetch(`/api/reports/${report.id}/export.md`, { cache: 'no-store' });
    setPreview(await res.text());
    setView('preview');
  };

  if (error && !report)
    return (
      <div className="p-3">
        <ErrorBox message={error} />
      </div>
    );
  if (!report || !meta) return <Loading />;

  return (
    <div className="flex h-full min-h-0 flex-col text-sm">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line p-2 print:hidden">
        <strong className="truncate">{report.title}</strong>
        <span className="text-xs text-ink-3">{report.findingsList.length} {report.findingsList.length > 1 ? 'findings' : 'finding'}</span>
        {saved && (
          <span role="status" className="text-xs text-ok">
            {saved}
          </span>
        )}
        <div className="ml-auto flex flex-wrap gap-1">
          <Button variant={view === 'edit' ? 'secondary' : 'ghost'} onClick={() => setView('edit')}>
            Éditer
          </Button>
          <Button
            variant={view === 'preview' ? 'secondary' : 'ghost'}
            onClick={() => void showPreview()}
          >
            Aperçu
          </Button>
          <a
            href={`/api/reports/${report.id}/export.md`}
            download
            className="inline-flex min-h-8 items-center rounded-md border border-line px-3 text-sm transition-colors hover:border-ink-3 hover:bg-panel-2"
          >
            Exporter en .md
          </a>
          {view === 'preview' && <Button onClick={() => window.print()}>Imprimer / PDF</Button>}
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      {view === 'preview' ? (
        <div className="min-h-0 flex-1 overflow-auto p-4" data-testid="report-preview">
          <Markdown>{preview}</Markdown>
        </div>
      ) : (
        <div
          className={`min-h-0 flex-1 ${compact ? 'flex flex-col overflow-y-auto' : 'overflow-y-auto md:grid md:grid-cols-[18rem_minmax(0,1fr)] md:overflow-hidden'}`}
        >
          <aside
            className={`border-line p-3 ${compact ? 'shrink-0 border-b' : 'border-b md:overflow-y-auto md:border-r md:border-b-0'}`}
          >
            <details open={!compact} className="mb-2">
              <summary className="font-semibold">
                Informations du rapport
              </summary>
              <div className="mt-2 space-y-1.5 text-xs">
                <label className="block">
                  Titre{' '}
                  <input
                    aria-label="Titre du rapport"
                    className={field}
                    value={meta.title}
                    onChange={(e) => setMeta({ ...meta, title: e.target.value })}
                  />
                </label>
                <label className="block">
                  Client{' '}
                  <input
                    aria-label="Client"
                    className={field}
                    value={meta.client}
                    onChange={(e) => setMeta({ ...meta, client: e.target.value })}
                  />
                </label>
                <label className="block">
                  Auteur{' '}
                  <input
                    aria-label="Auteur"
                    className={field}
                    value={meta.author}
                    onChange={(e) => setMeta({ ...meta, author: e.target.value })}
                  />
                </label>
                <label className="block">
                  Statut
                  <select
                    aria-label="Statut du rapport"
                    className={field}
                    value={meta.status}
                    onChange={(e) => setMeta({ ...meta, status: e.target.value as ReportStatus })}
                  >
                    {(Object.keys(REPORT_STATUS_LABELS) as ReportStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {REPORT_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  Périmètre (Markdown){' '}
                  <textarea
                    aria-label="Périmètre"
                    className={`${field} h-16`}
                    value={meta.scopeMd}
                    onChange={(e) => setMeta({ ...meta, scopeMd: e.target.value })}
                  />
                </label>
                <label className="block">
                  Synthèse (Markdown){' '}
                  <textarea
                    aria-label="Synthèse"
                    className={`${field} h-16`}
                    value={meta.summaryMd}
                    onChange={(e) => setMeta({ ...meta, summaryMd: e.target.value })}
                  />
                </label>
                <Button onClick={() => void saveMeta()}>Enregistrer les informations</Button>
              </div>
            </details>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold">
                Findings
              </span>
              <Button variant="ghost" onClick={() => void addFinding()}>
                + Nouveau
              </Button>
            </div>
            <ol aria-label="Findings du rapport" className="divide-y divide-line border-y border-line">
              {report.findingsList.map((f, i) => (
                <li
                  key={f.id}
                  className={`flex items-center gap-1 px-2 py-2 text-xs ${selectedId === f.id ? 'bg-panel-2' : ''}`}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setSelectedId(f.id)}
                  >
                    <span className="block truncate">
                      {i + 1}. {f.title}
                    </span>
                    <span className="mt-0.5 flex items-center gap-2">
                      <SeverityBadge severity={f.severity} score={f.cvssScore} />
                      {f.cwe && <span className="text-ink-3">{f.cwe}</span>}
                    </span>
                  </button>
                  <span className="flex flex-col">
                    <button
                      type="button"
                      aria-label="Monter"
                      className="text-ink-3 hover:text-ink"
                      onClick={() => void move(f.id, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      aria-label="Descendre"
                      className="text-ink-3 hover:text-ink"
                      onClick={() => void move(f.id, 1)}
                    >
                      ▼
                    </button>
                  </span>
                </li>
              ))}
              {report.findingsList.length === 0 && (
                <li className="py-2 text-ink-2">
                  Aucun finding. Ajoute-en un, ou envoie un résultat depuis le proxy ou le SAST.
                </li>
              )}
            </ol>
          </aside>
          <div className={compact ? 'p-3' : 'min-h-0 p-3 sm:p-5 md:overflow-y-auto'}>
            {!selected || !draft ? (
              <p className="text-ink-2">
                Sélectionne un finding pour l&apos;éditer. Le score CVSS 4.0 est recalculé par le
                serveur à chaque enregistrement.
              </p>
            ) : (
              <form
                className="max-w-3xl space-y-4 text-sm"
                aria-label="Finding"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveFinding();
                }}
              >
                <label className="block">
                  Titre{' '}
                  <input
                    aria-label="Titre du finding"
                    className={field}
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  />
                </label>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="block">
                    CWE{' '}
                    <input
                      aria-label="CWE"
                      placeholder="CWE-89"
                      className={field}
                      value={draft.cwe}
                      onChange={(e) => setDraft({ ...draft, cwe: e.target.value.toUpperCase() })}
                    />
                  </label>
                  <label className="block">
                    Actif concerné{' '}
                    <input
                      aria-label="Actif"
                      className={field}
                      value={draft.asset}
                      onChange={(e) => setDraft({ ...draft, asset: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    Statut
                    <select
                      aria-label="Statut du finding"
                      className={field}
                      value={draft.status}
                      onChange={(e) =>
                        setDraft({ ...draft, status: e.target.value as FindingStatus })
                      }
                    >
                      {(Object.keys(FINDING_STATUS_LABELS) as FindingStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {FINDING_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <CvssCalculator
                  vector={draft.cvssVector}
                  onChange={(v) => setDraft({ ...draft, cvssVector: v })}
                />
                {(
                  [
                    ['descriptionMd', 'Description'],
                    ['stepsMd', 'Étapes de reproduction'],
                    ['impactMd', 'Impact'],
                    ['remediationMd', 'Recommandation'],
                    ['referencesMd', 'Références'],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="block">
                    {label} (Markdown)
                    <textarea
                      aria-label={label}
                      className={`${field} h-20 font-mono`}
                      value={draft[k]}
                      onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                    />
                  </label>
                ))}
                <div className="flex gap-2">
                  <Button type="submit" variant="primary">
                    Enregistrer le finding
                  </Button>
                  <Button variant="danger" onClick={() => void deleteFinding()} className="ml-auto">
                    Supprimer
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
