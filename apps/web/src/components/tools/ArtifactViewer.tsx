'use client';

import { useEffect, useMemo, useState } from 'react';
import { ErrorBox } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

/** Visionneuse d'artefacts (scans, logs, historiques) avec numéros de ligne et filtre. */
export function ArtifactViewer({ slug, artifacts }: { slug: string; artifacts: string[] }) {
  const [selected, setSelected] = useState(artifacts[0] ?? null);
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (!selected) return;
    setContent(null);
    api
      .get<{ content: string }>(`/rooms/${slug}/artifacts/${encodeURIComponent(selected)}`)
      .then((r) => {
        setContent(r.content);
        setError(null);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [slug, selected]);

  const lines = useMemo(() => {
    const all = (content ?? '').replace(/\n$/, '').split('\n').map((text, i) => ({ n: i + 1, text }));
    const f = filter.trim().toLowerCase();
    return f ? all.filter((l) => l.text.toLowerCase().includes(f)) : all;
  }, [content, filter]);

  if (artifacts.length === 0) return <p className="p-4 text-sm text-ink-3">Aucun artefact pour cette room.</p>;

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <nav aria-label="Artefacts" className="flex shrink-0 overflow-x-auto border-b border-line py-1 md:block md:w-52 md:overflow-y-auto md:border-r md:border-b-0 md:py-2">
        {artifacts.map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => setSelected(a)}
            className={`block shrink-0 truncate px-3 py-1.5 text-left font-mono text-xs transition-colors md:w-full ${a === selected ? 'bg-panel-2 text-ink' : 'text-ink-2 hover:text-ink'}`}
            title={a}
          >
            {a}
          </button>
        ))}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-line p-2">
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filtrer : 8443, tcpwrapped, 10.10.20.5"
            aria-label="Filtrer les lignes"
            className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1 font-mono text-xs placeholder:text-ink-3"
          />
          <span className="text-xs whitespace-nowrap text-ink-3">{lines.length} {lines.length > 1 ? 'lignes' : 'ligne'}</span>
        </div>
        {error && <div className="p-3"><ErrorBox message={error} /></div>}
        {content !== null && filter && lines.length === 0 && <p className="p-3 text-sm text-ink-2">Aucune ligne ne contient « {filter} ».</p>}
        <pre className="min-h-0 flex-1 overflow-auto bg-well p-2 font-mono text-xs leading-5">
          {lines.map((l) => (
            <div key={l.n} className="flex hover:bg-panel-2/60">
              <span className="w-10 shrink-0 select-none pr-3 text-right text-ink-3">{l.n}</span>
              <span className="whitespace-pre text-ink">{l.text}</span>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}
