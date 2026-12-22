'use client';

import { useMemo, useState } from 'react';
import { CHEATSHEET_CATEGORY_LABELS, type CheatsheetView } from '@mjh/shared';
import { Badge, Button, ErrorBox, Loading } from '@/components/ui';
import { useApi } from '@/lib/hooks';

/**
 * Cheat-sheets (content/cheatsheets/*.yaml). Dans le cockpit, filtrées sur les fiches recommandées
 * par la room, avec un bouton « → Terminal » qui insère la commande au prompt (sans l'exécuter).
 */
export function Cheatsheets({
  ids,
  onInsert,
  compact = false,
}: {
  /** Fiches à afficher (toutes si absent). */
  ids?: string[];
  onInsert?: (cmd: string) => void;
  compact?: boolean;
}) {
  const { data, error } = useApi<CheatsheetView[]>('/cheatsheets');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const sheets = useMemo(() => {
    const all = data ?? [];
    const scoped = ids && ids.length ? ids.flatMap((id) => all.filter((s) => s.id === id)) : all;
    const q = query.trim().toLowerCase();
    if (!q) return scoped;
    return scoped
      .map((s) => ({
        ...s,
        entries: s.entries.filter((e) => `${e.cmd} ${e.desc}`.toLowerCase().includes(q)),
      }))
      .filter((s) => s.entries.length > 0 || `${s.title} ${s.tool} ${s.aliases.join(' ')}`.toLowerCase().includes(q));
  }, [data, ids, query]);

  if (error) return <div className="p-4"><ErrorBox message={error} /></div>;
  if (!data) return <Loading />;

  const copy = (cmd: string) => {
    void navigator.clipboard?.writeText(cmd);
    setCopied(cmd);
    setTimeout(() => setCopied((c) => (c === cmd ? null : c)), 1200);
  };

  return (
    <div className={`flex h-full min-h-0 flex-col ${compact ? '' : 'gap-3'}`}>
      <div className="shrink-0 px-4 py-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filtrer : nmap, base64, robots, -sT…"
          aria-label="Filtrer les cheat-sheets"
          className="w-full rounded-md border border-line bg-panel px-2.5 py-1.5 text-sm"
        />
        {onInsert && (
          <p className="mt-1.5 text-xs text-ink-3">
            Les paramètres <code className="font-mono text-ink">&lt;EN_MAJUSCULES&gt;</code> sont à remplacer avant d’appuyer sur Entrée.
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {sheets.length === 0 && <p className="text-sm text-ink-3">Aucune commande ne correspond.</p>}
        {sheets.map((s) => (
          <details key={s.id} open={!compact || sheets.length <= 2 || query !== ''} className="border-t border-line" data-testid={`cheatsheet-${s.id}`}>
            <summary className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
              <span className="mr-auto font-semibold">{s.title}</span>
              <Badge tone="info">{CHEATSHEET_CATEGORY_LABELS[s.category]}</Badge>
              {s.usedCount > 0 && <Badge>utilisée {s.usedCount}×</Badge>}
            </summary>
            <div className="pb-3 text-sm">
              <p className="text-ink-2">{s.summary}</p>
              {s.caution && (
                <p className="mt-2 text-sm text-warn">{s.caution}</p>
              )}
              <ul className="mt-2 divide-y divide-line">
                {s.entries.map((e) => (
                  <li key={e.cmd} className="flex flex-wrap items-start gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <code className="block break-all font-mono text-xs">{e.cmd}</code>
                      <span className="text-xs text-ink-2">{e.desc}</span>
                      {e.level === 'avance' && <span className="ml-2 text-xs text-ink-3">(avancé)</span>}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button variant="ghost" size="sm" onClick={() => copy(e.cmd)} aria-label={`Copier ${e.cmd}`}>
                        {copied === e.cmd ? 'Copié' : 'Copier'}
                      </Button>
                      {onInsert && (
                        <Button variant="secondary" size="sm" onClick={() => onInsert(e.cmd)} aria-label={`Insérer dans le terminal : ${e.cmd}`}>
                          → Terminal
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {s.docs && (
                <a href={s.docs} target="_blank" rel="noreferrer noopener" className="mt-1 inline-block text-sm text-accent hover:underline">
                  Documentation officielle ↗
                </a>
              )}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
