'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DOMAIN_LABELS, DOMAINS, ROOM_MODE_LABELS, type RoomSummary } from '@mjh/shared';
import { ErrorBox, Loading, Page, PageHeader } from '@/components/ui';
import { difficultyLabel } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function RoomsPage() {
  const { data, error, loading } = useApi<RoomSummary[]>('/rooms');
  const [domain, setDomain] = useState('');
  const [mode, setMode] = useState('');

  const rooms = useMemo(
    () => (data ?? []).filter((r) => (!domain || r.domain === domain) && (!mode || r.mode === mode)),
    [data, domain, mode],
  );

  return (
    <Page>
      <PageHeader
        title="Rooms"
        actions={
          <div className="flex flex-wrap gap-2 text-sm">
            <select aria-label="Filtrer par domaine" value={domain} onChange={(e) => setDomain(e.target.value)} className="h-8 max-w-full rounded-md border border-line bg-panel px-2">
              <option value="">Tous les domaines</option>
              {Object.entries(DOMAIN_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select aria-label="Filtrer par mode" value={mode} onChange={(e) => setMode(e.target.value)} className="h-8 rounded-md border border-line bg-panel px-2">
              <option value="">Tous les modes</option>
              {Object.entries(ROOM_MODE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
        }
      >
        Défis guidés, tickets d&apos;entreprise et boîtes noires.
      </PageHeader>
      {error && <ErrorBox message={error} />}
      {loading && <Loading />}
      {!loading && !error && rooms.length === 0 && (
        <p className="text-ink-2">
          {data?.length ? 'Aucune room pour ces filtres.' : <>Catalogue vide. Lance <code className="font-mono text-sm">pnpm content:sync</code>, puis recharge la page.</>}
        </p>
      )}
      <div className="space-y-10">
        {DOMAINS.map((d) => {
          const list = rooms.filter((r) => r.domain === d);
          if (list.length === 0) return null;
          return (
            <section key={d} className="grid gap-x-8 border-t border-line pt-3 lg:grid-cols-[13rem_minmax(0,1fr)]">
              <h2 className="mb-1 text-sm font-medium text-ink-2 lg:pt-3">{DOMAIN_LABELS[d]}</h2>
              <ul className="divide-y divide-line">
                {list.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/rooms/${r.slug}`} className="group grid gap-x-8 gap-y-1.5 py-3 sm:grid-cols-[minmax(0,1fr)_9.5rem]">
                      <span>
                        <span className="text-lg font-medium transition-colors group-hover:text-accent">{r.title}</span>
                        <span className="mt-0.5 block max-w-[62ch] text-sm text-ink-2">{r.summary}</span>
                      </span>
                      <span className="flex flex-wrap gap-x-3 text-sm text-ink-3 sm:block sm:pt-1">
                        <span className="block">{ROOM_MODE_LABELS[r.mode]}</span>
                        <span className="block">{difficultyLabel(r.difficulty)}, {r.estimatedMin} min</span>
                        <span className={`block ${r.tasksSolved === r.tasksTotal ? 'text-ok' : r.tasksSolved > 0 ? 'text-ink' : ''}`}>
                          {r.tasksSolved === r.tasksTotal ? 'Terminée' : `${r.tasksSolved}/${r.tasksTotal} tâches`}, {r.xpEarned}/{r.xpTotal} XP
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Page>
  );
}
