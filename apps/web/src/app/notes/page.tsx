'use client';

import Link from 'next/link';
import type { NoteView } from '@mjh/shared';
import { NotesEditor } from '@/components/cockpit/NotesEditor';
import { ErrorBox, Page, Section } from '@/components/ui';
import { useApi } from '@/lib/hooks';

export default function NotesPage() {
  const { data, error } = useApi<NoteView[]>('/notes');
  const roomNotes = (data ?? []).filter((n) => n.roomSlug && n.bodyMd.trim());
  return (
    <Page>
      <h1 className="mb-6 text-2xl font-semibold">Carnet</h1>
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="h-[max(20rem,calc(100dvh-14rem))]">
          <NotesEditor path="/notes/global" />
        </div>
        <Section title="Notes de mission">
          {error ? (
            <ErrorBox message={error} />
          ) : roomNotes.length === 0 ? (
            <p className="text-sm text-ink-2">Les notes prises dans une room (Alt+N) apparaissent ici.</p>
          ) : (
            <ul className="-mt-3 divide-y divide-line text-sm">
              {roomNotes.map((n) => (
                <li key={n.id} className="py-2.5">
                  <Link href={`/rooms/${n.roomSlug}`} className="text-accent hover:underline">{n.roomSlug}</Link>
                  <p className="line-clamp-2 text-ink-3">{n.bodyMd.slice(0, 140)}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </Page>
  );
}
