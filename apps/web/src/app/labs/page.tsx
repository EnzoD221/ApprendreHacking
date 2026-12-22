'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { LabView } from '@mjh/shared';
import { LAB_STATE_LABELS, LabHelp } from '@/components/tools/LabPanel';
import { Badge, Button, ErrorBox, Loading, Page, PageHeader } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';

/** Vue d'ensemble des labs Docker (Phase 5) : ce qui tourne, et un seul bouton pour tout arrêter. */
export default function LabsPage() {
  const { data, error, loading, reload } = useApi<LabView[]>('/labs');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 5000);
    return () => clearInterval(id);
  }, [reload]);

  const stopAll = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await api.post('/labs/stop-all');
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : String(e));
    } finally {
      await reload();
      setBusy(false);
    }
  };
  const blocked = data?.find((l) => l.blocker);
  const active = data?.filter((l) => l.state !== 'stopped') ?? [];

  return (
    <Page>
      <PageHeader
        title="Labs Docker"
        actions={
          <Button variant="danger" disabled={busy || active.length === 0} onClick={() => void stopAll()}>
            {busy ? 'Arrêt…' : 'Tout arrêter'}
          </Button>
        }
      >
        Les cibles réelles des rooms. Un lab se démarre depuis l&apos;onglet « Lab Docker » de sa room.
      </PageHeader>
      {blocked?.blocker && <LabHelp blocker={blocked.blocker} message={blocked.message} />}
      {(error ?? actionError) && <ErrorBox message={(error ?? actionError)!} />}
      {loading && <Loading />}
      <ul className="mt-6 divide-y divide-line border-y border-line" aria-label="Liste des labs">
        {data?.map((l) => (
          <li key={l.roomSlug} className="flex items-center gap-4 py-3.5">
            <div className="min-w-0 flex-1">
              <Link href={`/rooms/${l.roomSlug}`} className="text-lg font-medium transition-colors hover:text-accent">{l.roomTitle}</Link>
              <p className="mt-0.5 font-mono text-xs break-words text-ink-3">{l.services.map((s) => `${s.hostname}${s.ip ? ` (${s.ip})` : ''}`).join(' · ')}</p>
            </div>
            <Badge tone={LAB_STATE_LABELS[l.state].tone}>{LAB_STATE_LABELS[l.state].label}</Badge>
          </li>
        ))}
      </ul>
    </Page>
  );
}
