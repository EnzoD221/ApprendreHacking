'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo } from 'react';
import { ReportEditor } from '@/components/report/ReportEditor';
import { ErrorBox } from '@/components/ui';

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const reportId = Number(id);
  const source = useMemo(() => ({ reportId }), [reportId]);
  if (!Number.isInteger(reportId) || reportId <= 0)
    return (
      <div className="p-6">
        <ErrorBox message="Identifiant de rapport invalide." />
      </div>
    );
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-4 py-2 text-sm print:hidden">
        <Link href="/reports" className="text-ink-3 hover:text-ink">
          ← Tous les rapports
        </Link>
      </div>
      <div className="min-h-0 flex-1">
        <ReportEditor source={source} />
      </div>
    </div>
  );
}
