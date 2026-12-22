'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SAST_TRIAGE_LABELS,
  type ReportFindingView,
  type SastFindingView,
  type SastScanView,
  type SastSeverity,
  type SastTriage,
} from '@mjh/shared';
import { Badge, Button, ErrorBox, tabClass } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

const SEV_TONE: Record<SastSeverity, 'danger' | 'warn' | 'info' | 'neutral'> = {
  critical: 'danger',
  high: 'danger',
  medium: 'warn',
  low: 'info',
  info: 'neutral',
};
const SEV_LABEL: Record<SastSeverity, string> = {
  critical: 'Critique',
  high: 'Haute',
  medium: 'Moyenne',
  low: 'Basse',
  info: 'Info',
};
const CONF_LABEL = {
  high: 'confiance haute',
  medium: 'confiance moyenne',
  low: 'confiance basse',
} as const;

/** Revue de code assistée par un analyseur statique (SAST) : l'outil propose, l'analyste trie. */
export function SastReview({ slug, onActivity }: { slug: string; onActivity: () => void }) {
  const [mode, setMode] = useState<'room' | 'adhoc'>('room');
  const [scan, setScan] = useState<SastScanView | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [code, setCode] = useState<string>('');
  const [selected, setSelected] = useState<SastFindingView | null>(null);
  const [triageFilter, setTriageFilter] = useState<SastTriage | 'all'>('all');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const s = await api.get<SastScanView>(`/rooms/${slug}/sast`);
      setScan(s);
      setFile((f) => f ?? s.files[0]?.name ?? null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [slug]);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!file) return;
    api
      .get<{ content: string }>(`/rooms/${slug}/sast/files/${encodeURIComponent(file)}`)
      .then((r) => setCode(r.content))
      .catch((e: unknown) => setError(errMsg(e)));
  }, [slug, file]);

  useEffect(() => {
    if (!selected) return;
    setNote(selected.note);
    const el = codeRef.current?.querySelector(`[data-line="${selected.line}"]`);
    el?.scrollIntoView({ block: 'center' });
  }, [selected]);

  const choose = (f: SastFindingView) => {
    setFile(f.file);
    setSelected(f);
  };

  const triage = async (status: SastTriage) => {
    if (!selected) return;
    try {
      const updated = await api.put<SastFindingView>(`/rooms/${slug}/sast/triage`, {
        findingId: selected.id,
        status,
        note,
      });
      setSelected(updated);
      setScan((s) =>
        s ? { ...s, findings: s.findings.map((f) => (f.id === updated.id ? updated : f)) } : s,
      );
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const toReport = async () => {
    if (!selected) return;
    try {
      const f = await api.post<ReportFindingView>(`/rooms/${slug}/report/from-sast`, {
        findingId: selected.id,
      });
      setNotice(
        `Ajouté au rapport : « ${f.title} ». Note-le avec le calculateur CVSS dans l'onglet Rapport.`,
      );
      onActivity();
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const findings = useMemo(
    () => (scan?.findings ?? []).filter((f) => triageFilter === 'all' || f.triage === triageFilter),
    [scan, triageFilter],
  );
  const fileFindings = useMemo(
    () => new Map((scan?.findings ?? []).filter((f) => f.file === file).map((f) => [f.line, f])),
    [scan, file],
  );

  if (mode === 'adhoc') return <Adhoc onBack={() => setMode('room')} />;
  if (scan && scan.files.length === 0) {
    return (
      <div className="space-y-2 p-4 text-sm text-ink-3">
        <p>Aucun code source à analyser dans cette room.</p>
        <Button onClick={() => setMode('adhoc')}>Analyser un extrait collé</Button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line p-2 text-xs">
        <span className="text-ink-3">
          {scan?.findings.length ?? 0} résultats sur {scan?.files.length ?? 0} fichiers
        </span>
        <select
          aria-label="Filtrer par tri"
          value={triageFilter}
          onChange={(e) => setTriageFilter(e.target.value as SastTriage | 'all')}
          className="rounded-md border border-line bg-panel px-1"
        >
          <option value="all">Tous</option>
          {(Object.keys(SAST_TRIAGE_LABELS) as SastTriage[]).map((t) => (
            <option key={t} value={t}>
              {SAST_TRIAGE_LABELS[t]}
            </option>
          ))}
        </select>
        <Button variant="ghost" onClick={() => setMode('adhoc')} className="ml-auto">
          Analyser un extrait…
        </Button>
      </div>
      {error && <ErrorBox message={error} />}
      {notice && (
        <p role="status" className="border-b border-line bg-ok/10 px-3 py-1.5 text-sm text-ok">
          {notice}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside
          className="max-h-[30%] shrink-0 overflow-y-auto border-b border-line text-xs md:max-h-none md:w-60 md:border-r md:border-b-0"
          aria-label="Résultats SAST"
        >
          <ul>
            {findings.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => choose(f)}
                  className={`block w-full border-b border-line px-3 py-2 text-left hover:bg-panel-2 ${selected?.id === f.id ? 'bg-panel-2' : ''}`}
                >
                  <span className="flex items-center gap-1">
                    <Badge tone={SEV_TONE[f.severity]}>{SEV_LABEL[f.severity]}</Badge>
                    <span className="font-mono text-ink-3">
                      {f.file}:{f.line}
                    </span>
                    {f.triage !== 'todo' && (
                      <span
                        className={`ml-auto ${f.triage === 'tp' ? 'text-danger' : 'text-ink-3'}`}
                      >
                        {f.triage === 'tp' ? 'VP' : 'FP'}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block">{f.title}</span>
                  <span className="text-ink-3">
                    {f.cwe} · {CONF_LABEL[f.confidence]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className="flex shrink-0 overflow-x-auto overflow-y-hidden border-b border-line px-1"
            role="tablist"
            aria-label="Fichiers"
          >
            {scan?.files.map((f) => (
              <button
                key={f.name}
                type="button"
                role="tab"
                aria-selected={file === f.name}
                onClick={() => setFile(f.name)}
                className={tabClass(file === f.name, 'px-2 py-1 font-mono text-xs').replace('-mb-px ', '')}
              >
                {f.name}
              </button>
            ))}
          </div>
          <div
            ref={codeRef}
            className="min-h-0 flex-1 overflow-auto bg-well py-1 font-mono text-xs"
            aria-label={`Code source ${file ?? ''}`}
          >
            {code.split('\n').map((line, i) => {
              const n = i + 1;
              const f = fileFindings.get(n);
              return (
                <div
                  key={n}
                  data-line={n}
                  className={`flex ${selected?.line === n && selected.file === file ? 'bg-accent/20' : f ? 'bg-danger/10' : ''}`}
                >
                  <span className="w-10 shrink-0 select-none pr-2 text-right text-ink-3">{n}</span>
                  <button
                    type="button"
                    className="w-4 shrink-0 text-danger"
                    aria-label={f ? `Résultat ligne ${n}` : undefined}
                    tabIndex={f ? 0 : -1}
                    onClick={() => f && setSelected(f)}
                  >
                    {f ? '●' : ''}
                  </button>
                  <span className="whitespace-pre">{line}</span>
                </div>
              );
            })}
          </div>
          {selected && (
            <div
              className="max-h-[50%] shrink-0 overflow-y-auto border-t border-line p-3 text-sm"
              aria-label="Détail du résultat"
            >
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <strong>{selected.title}</strong>
                <Badge tone={SEV_TONE[selected.severity]}>{SEV_LABEL[selected.severity]}</Badge>
                <Badge>{selected.cwe}</Badge>
                <Badge>{selected.owasp}</Badge>
                <span className="text-ink-3">
                  {selected.ruleId} · {CONF_LABEL[selected.confidence]}
                </span>
              </div>
              <p className="mb-1">{selected.message}</p>
              <p className="mb-2 text-ink-2">
                <span className="text-ink-3">Correction : </span>
                {selected.remediation}
              </p>
              <label className="mb-1 block">
                <span className="text-ink-3">Note d&apos;analyse</span>
                <textarea
                  aria-label="Note d'analyse"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-0.5 block h-12 w-full rounded-md border border-line bg-panel px-2 py-1"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={selected.triage === 'tp' ? 'primary' : 'secondary'}
                  onClick={() => void triage('tp')}
                >
                  Vrai positif
                </Button>
                <Button
                  variant={selected.triage === 'fp' ? 'primary' : 'secondary'}
                  onClick={() => void triage('fp')}
                >
                  Faux positif
                </Button>
                <Button variant="ghost" onClick={() => void triage('todo')}>
                  À trier
                </Button>
                <Button onClick={() => void toReport()} className="ml-auto">
                  Ajouter au rapport
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Adhoc({ onBack }: { onBack: () => void }) {
  const [filename, setFilename] = useState('extrait.py');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<SastScanView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setError(null);
    try {
      setResult(await api.post<SastScanView>('/sast/scan', { filename, code }));
    } catch (e) {
      setError(errMsg(e));
    }
  };
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>
          ← Code de la room
        </Button>
        <label>
          Nom du fichier{' '}
          <input
            aria-label="Nom du fichier"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            className="rounded-md border border-line bg-panel px-1 font-mono"
          />
        </label>
        <Button
          variant="primary"
          onClick={() => void run()}
          disabled={!code.trim()}
          className="ml-auto"
        >
          Analyser
        </Button>
      </div>
      <textarea
        aria-label="Code à analyser"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        spellCheck={false}
        placeholder="Colle ici du code Python, JavaScript ou PHP. Il est analysé, jamais exécuté."
        className="h-48 shrink-0 rounded-md border border-line bg-panel p-2 font-mono text-xs"
      />
      {error && <ErrorBox message={error} />}
      {result && (
        <ul className="space-y-1">
          {result.findings.length === 0 && (
            <li className="text-ink-3">
              Aucun résultat. Le code n&apos;est pas forcément sûr pour autant : un SAST a des angles
              morts.
            </li>
          )}
          {result.findings.map((f) => (
            <li key={f.id} className="border-t border-line py-3">
              <span className="flex flex-wrap gap-x-3">
                <Badge tone={SEV_TONE[f.severity]}>{SEV_LABEL[f.severity]}</Badge>
                <span className="font-mono">ligne {f.line}</span>
                <strong>{f.title}</strong>
                <span className="text-ink-3">
                  {f.cwe} · {CONF_LABEL[f.confidence]}
                </span>
              </span>
              <code className="mt-1 block whitespace-pre-wrap text-ink-2">{f.snippet}</code>
              <span className="mt-1 block text-ink-3">{f.remediation}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
