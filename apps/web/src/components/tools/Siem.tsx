'use client';

import { useEffect, useState } from 'react';
import type { SiemSearchResult, SiemSourceView, SiemValue } from '@mjh/shared';
import { Button, ErrorBox, Kbd } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const EXAMPLES = [
  'event.outcome:failure',
  'event.outcome:failure | stats count, dc(user.name) by source.ip | sort -count | head 10',
  'event.code:4624 AND winlog.logon.type:10 | table @timestamp, user.name, source.ip, host.name',
  'process.command_line:*powershell* NOT user.name:SYSTEM',
];

const fmt = (v: SiemValue) => (v === null ? '∅' : String(v));
const quote = (v: string) => (/^[\w.@\-:/]+$/.test(v) ? v : `"${v.replace(/"/g, '\\"')}"`);

/** SIEM pédagogique : recherche sur les journaux JSON de la room (syntaxe proche de KQL/SPL). */
export function Siem({ slug }: { slug: string }) {
  const [sources, setSources] = useState<SiemSourceView[] | null>(null);
  const [source, setSource] = useState<string>('');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<SiemSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openEvent, setOpenEvent] = useState<number | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    api
      .get<SiemSourceView[]>(`/rooms/${slug}/siem/sources`)
      .then(setSources)
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [slug]);

  const search = async (q = query) => {
    setBusy(true);
    setError(null);
    try {
      const toIso = (v: string) => (v ? new Date(`${v}Z`).toISOString() : null);
      setResult(
        await api.post<SiemSearchResult>(`/rooms/${slug}/siem/search`, {
          query: q,
          source: source || null,
          from: toIso(from),
          to: toIso(to),
          limit: 200,
        }),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const addFilter = (field: string, value: string, negate = false) => {
    const clause = `${negate ? 'NOT ' : ''}${field}:${quote(value)}`;
    const q = query.trim() ? `${query.split('|')[0]!.trim()} AND ${clause}` : clause;
    setQuery(q);
    void search(q);
  };

  if (sources && sources.length === 0)
    return <p className="p-4 text-sm text-ink-3">Aucun journal SIEM dans cette room.</p>;
  const maxBucket = Math.max(1, ...(result?.histogram.map((h) => h.count) ?? [1]));
  // Résumé d'un événement : d'abord les champs qui varient dans le résultat (les constants n'apprennent rien).
  const constant = new Set(
    result && result.events.length > 1
      ? result.fieldStats.filter((f) => f.distinct <= 1).map((f) => f.field)
      : [],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="shrink-0 space-y-2 border-b border-line p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-md border border-line bg-panel px-1 text-xs"
          >
            <option value="">Toutes les sources</option>
            {sources?.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} ({s.events})
              </option>
            ))}
          </select>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Requête SIEM"
            placeholder="ex. event.outcome:failure | stats count by source.ip"
            spellCheck={false}
            className="min-w-0 flex-1 basis-56 rounded-md border border-line bg-panel px-2 py-1 font-mono text-sm"
          />
          <Button type="submit" variant="primary" disabled={busy}>
            Rechercher
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
          <label>
            Du (UTC){' '}
            <input
              type="datetime-local"
              step={1}
              aria-label="Début (UTC)"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-md border border-line bg-panel px-1"
            />
          </label>
          <label>
            au{' '}
            <input
              type="datetime-local"
              step={1}
              aria-label="Fin (UTC)"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-md border border-line bg-panel px-1"
            />
          </label>
          <button type="button" className="ml-auto text-sm text-accent hover:underline" onClick={() => setHelp(!help)}>
            {help ? 'Masquer la syntaxe' : 'Aide sur la syntaxe'}
          </button>
        </div>
        {help && (
          <div className="py-1 text-sm text-ink-2 [&_code]:font-mono [&_code]:text-xs [&_code]:text-ink">
            <p>
              Filtres : <code>champ:valeur</code>, jokers <code>*</code>, comparaisons{' '}
              <code>champ&gt;=10</code>, <code>AND</code> / <code>OR</code> / <code>NOT</code>,
              parenthèses, texte libre. Ajoute ensuite des commandes après <Kbd>|</Kbd> :{' '}
              <code>stats count, dc(champ) by champ</code>, <code>where count &gt; 5</code>,{' '}
              <code>sort -count</code>, <code>head 10</code>, <code>table a, b</code>.
            </p>
            <ul className="mt-1 space-y-0.5">
              {EXAMPLES.map((ex) => (
                <li key={ex}>
                  <button
                    type="button"
                    className="font-mono text-accent hover:underline"
                    onClick={() => setQuery(ex)}
                  >
                    {ex}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
      {error && (
        <div className="p-2">
          <ErrorBox message={error} />
        </div>
      )}
      {!result && !error && (
        <div className="p-4 text-sm text-ink-3">
          {sources?.map((s) => (
            <p key={s.name}>
              <span className="font-mono text-ink-2">{s.name}</span> : {s.events} événements, du{' '}
              {s.firstAt?.slice(0, 19).replace('T', ' ')} au{' '}
              {s.lastAt?.slice(0, 19).replace('T', ' ')} (UTC).
            </p>
          ))}
          <p className="mt-2 text-ink-2">
            Lance une recherche vide pour tout afficher, puis affine avec les champs.
          </p>
        </div>
      )}
      {result && (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside
            aria-label="Champs"
            className="max-h-28 shrink-0 overflow-y-auto border-b border-line p-3 text-xs md:max-h-none md:w-52 md:border-r md:border-b-0"
          >
            <p className="mb-2 text-sm font-semibold">Champs</p>
            {result.fieldStats.map((f) => (
              <details key={f.field} className="mb-1">
                <summary className="font-mono text-ink-2">
                  {f.field} <span className="text-ink-3">({f.distinct})</span>
                </summary>
                <ul className="ml-2">
                  {f.top.map((t) => (
                    <li key={t.value} className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Filtrer sur cette valeur"
                        className="truncate text-left font-mono hover:text-accent"
                        onClick={() => addFilter(f.field, t.value)}
                      >
                        {t.value}
                      </button>
                      <button
                        type="button"
                        title="Exclure cette valeur"
                        className="text-ink-3 hover:text-danger"
                        onClick={() => addFilter(f.field, t.value, true)}
                      >
                        ⊖
                      </button>
                      <span className="ml-auto text-ink-3">{t.count}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </aside>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="shrink-0 border-b border-line p-2">
              <p className="mb-1 text-xs text-ink-3">
                {result.total} {result.total > 1 ? 'événements' : 'événement'} en {result.tookMs} ms, par tranches de{' '}
                {result.bucketSeconds >= 3600
                  ? `${result.bucketSeconds / 3600} h`
                  : `${Math.round(result.bucketSeconds / 60)} min`}
              </p>
              <div
                className="flex h-12 items-end gap-px"
                role="img"
                aria-label={`Histogramme de ${result.histogram.length} intervalles`}
              >
                {result.histogram.map((h) => (
                  <div
                    key={h.start}
                    title={`${h.start.slice(0, 16).replace('T', ' ')} : ${h.count}`}
                    className="min-w-[2px] flex-1 bg-accent/70 hover:bg-accent"
                    style={{ height: `${Math.max(2, (h.count / maxBucket) * 100)}%` }}
                  />
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {result.table ? (
                <table className="w-full text-xs" aria-label="Résultat tabulaire">
                  <thead className="sticky top-0 bg-panel text-left text-ink-3">
                    <tr>
                      {result.table.columns.map((c) => (
                        <th key={c} className="px-2 py-1 font-mono">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.table.rows.map((r, i) => (
                      <tr key={i} className="font-mono border-t border-line hover:bg-panel-2">
                        {r.map((v, j) => (
                          <td key={j} className="px-2 py-0.5">
                            {fmt(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <ul aria-label="Événements" className="divide-y divide-line">
                  {result.events.map((e) => (
                    <li key={e.id} className="px-2 py-1 font-mono text-xs">
                      <button
                        type="button"
                        className="flex w-full gap-2 text-left"
                        onClick={() => setOpenEvent(openEvent === e.id ? null : e.id)}
                      >
                        <span className="shrink-0 text-ink-3">
                          {e.timestamp.slice(0, 19).replace('T', ' ')}
                        </span>
                        <span className="truncate">
                          {Object.entries(e.fields)
                            .filter(([k]) => k !== '@timestamp' && !constant.has(k))
                            .slice(0, 8)
                            .map(([k, v]) => `${k}=${fmt(v)}`)
                            .join('  ')}
                        </span>
                      </button>
                      {openEvent === e.id && (
                        <table className="my-1 ml-4 text-xs">
                          <tbody>
                            {Object.entries(e.fields).map(([k, v]) => (
                              <tr key={k}>
                                <td className="pr-3 text-ink-3">{k}</td>
                                <td className="break-all">{fmt(v)}</td>
                                <td className="pl-2">
                                  {v !== null && (
                                    <button
                                      type="button"
                                      className="text-ink-3 hover:text-accent"
                                      title="Filtrer sur cette valeur"
                                      onClick={() => addFilter(k, String(v))}
                                    >
                                      ⊕
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                            <tr>
                              <td className="pr-3 text-ink-3">_source</td>
                              <td>{e.source}</td>
                            </tr>
                          </tbody>
                        </table>
                      )}
                    </li>
                  ))}
                  {result.total > result.events.length && (
                    <li className="p-2 text-xs text-ink-3">
                      {result.total - result.events.length} autres événements : affine la requête ou
                      utilise « | stats ».
                    </li>
                  )}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
