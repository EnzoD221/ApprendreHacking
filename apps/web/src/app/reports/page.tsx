'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { REPORT_STATUS_LABELS, type ReportSummaryView, type ReportView } from '@mjh/shared';
import { SeverityBadge } from '@/components/report/CvssCalculator';
import { Badge, Button, ErrorBox, Loading, Page, PageHeader } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';

export default function ReportsPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useApi<ReportSummaryView[]>('/reports');
  const [title, setTitle] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const create = async () => {
    try {
      const r = await api.post<ReportView>('/reports', {
        title: title.trim() || 'Rapport de test d’intrusion',
      });
      router.push(`/reports/${r.id}`);
    } catch (e) {
      setCreateError(e instanceof ApiError ? e.message : String(e));
    }
  };

  const remove = async (id: number) => {
    await api.del(`/reports/${id}`).catch(() => undefined);
    await reload();
  };

  return (
    <Page>
      <PageHeader title="Rapports">
        Findings notés en CVSS 4.0, export Markdown ou impression. Le rapport d&apos;une room est créé à la
        première ouverture de son onglet Rapport.
      </PageHeader>
        <form
          className="mb-3 flex max-w-xl gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titre, ex. Audit applicatif interne"
            aria-label="Titre du nouveau rapport"
            className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1.5 text-sm"
          />
          <Button type="submit" variant="primary">
            Créer un rapport
          </Button>
        </form>
        {createError && <ErrorBox message={createError} />}
      {error && <ErrorBox message={error} />}
      {loading && <Loading />}
      <ul className="mt-6 divide-y divide-line border-y border-line" aria-label="Liste des rapports">
        {data?.map((r) => (
          <li
            key={r.id}
            className="flex items-center gap-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <Link href={`/reports/${r.id}`} className="text-lg font-medium transition-colors hover:text-accent">
                {r.title}
              </Link>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-3">
                <Badge tone={r.status === 'final' ? 'ok' : 'neutral'}>
                  {REPORT_STATUS_LABELS[r.status]}
                </Badge>
                {r.roomSlug && (
                  <Link href={`/rooms/${r.roomSlug}`} className="hover:text-ink">
                    Room : {r.roomTitle}
                  </Link>
                )}
                <span>{r.findings} {r.findings > 1 ? 'findings' : 'finding'}</span>
                {r.maxSeverity && <SeverityBadge severity={r.maxSeverity} />}
                <span>modifié le {new Date(r.updatedAt).toLocaleString('fr-FR')}</span>
              </div>
            </div>
            <Button
              variant="danger"
              onClick={() => void remove(r.id)}
              aria-label={`Supprimer ${r.title}`}
            >
              Supprimer
            </Button>
          </li>
        ))}
        {data && data.length === 0 && (
          <li className="py-3 text-ink-2">Aucun rapport. Crée-en un ci-dessus ou ouvre l&apos;onglet Rapport d&apos;une room.</li>
        )}
      </ul>
    </Page>
  );
}
