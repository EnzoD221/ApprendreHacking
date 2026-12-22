'use client';

import Link from 'next/link';
import { DOMAIN_LABELS, type Domain, type RoomSummary } from '@mjh/shared';
import { Badge, ErrorBox, Loading, Page, PageHeader, Section } from '@/components/ui';
import { useApi } from '@/lib/hooks';

interface SkillTree {
  domains: { id: Domain; requires: Domain[]; skills: string[]; rooms: string[]; planned: string[] }[];
}

const PHASES = [
  { n: 1, title: 'MVP Cockpit', detail: 'Dashboard, cockpit en deux panneaux, suivi de la progression et 3 premières rooms', status: 'terminée' },
  { n: 2, title: 'Terminal Kali réel', detail: 'Terminal dans le navigateur, relié à une AttackBox Docker, et cheat-sheets adaptées à chaque room', status: 'terminée' },
  { n: 3, title: "Émulateurs d'outils pro", detail: 'Proxy HTTP, SIEM, PCAP, SAST, rapports CVSS', status: 'terminée' },
  { n: 4, title: 'Sécurité IA et graphe AD', detail: "Traces d'agent et MCP, campagnes adversariales, graphe d'attaque AD", status: 'terminée' },
  { n: 5, title: 'Labs dynamiques Docker', detail: 'Démarrage, arrêt et réinitialisation depuis le cockpit, avec des scénarios de panne', status: 'terminée' },
];

export default function RoadmapPage() {
  const tree = useApi<SkillTree>('/skill-tree');
  const rooms = useApi<RoomSummary[]>('/rooms');
  if (tree.error) return <Page><ErrorBox message={tree.error} /></Page>;
  if (rooms.error) return <Page><ErrorBox message={rooms.error} /></Page>;
  if (!tree.data || !rooms.data) return <Loading />;
  const bySlug = new Map(rooms.data.map((r) => [r.slug, r]));

  return (
    <Page>
      <PageHeader title="Arbre de compétences">Sept domaines, des bases aux spécialités. Les prérequis donnent l&apos;ordre conseillé.</PageHeader>
      <ol>
        {tree.data.domains.map((d, i) => (
          <li key={d.id} className="grid gap-x-10 gap-y-3 border-t border-line py-5 md:grid-cols-[minmax(0,1fr)_20rem]">
            <div>
              <h2 className="text-lg font-semibold">{i + 1}. {DOMAIN_LABELS[d.id]}</h2>
              <p className="mt-1 max-w-[60ch] text-sm text-ink-2">{d.skills.join(', ')}</p>
              {d.requires.length > 0 && (
                <p className="mt-1.5 text-sm text-ink-3">Après : {d.requires.map((r) => DOMAIN_LABELS[r]).join(', ')}</p>
              )}
            </div>
            <ul className="space-y-1 text-sm">
              {d.rooms.map((slug) => {
                const r = bySlug.get(slug);
                return r ? (
                  <li key={slug} className="flex justify-between gap-4">
                    <Link href={`/rooms/${slug}`} className="text-accent hover:underline">{r.title}</Link>
                    <span className={`shrink-0 tabular-nums ${r.tasksSolved === r.tasksTotal ? 'text-ok' : 'text-ink-3'}`}>{r.tasksSolved}/{r.tasksTotal}</span>
                  </li>
                ) : null;
              })}
              {d.planned.map((p) => (
                <li key={p} className="flex justify-between gap-4 text-ink-3">
                  {p} <span className="shrink-0">à venir</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <Section title="Phases de la plateforme" className="mt-10">
        <ol className="-mt-3 divide-y divide-line text-sm">
          {PHASES.map((p) => (
            <li key={p.n} className="grid gap-x-6 py-2.5 sm:grid-cols-[14rem_minmax(0,1fr)_auto]">
              <p className="font-medium">{p.n}. {p.title}</p>
              <p className="text-ink-2">{p.detail}</p>
              <Badge tone={p.status === 'terminée' ? 'ok' : 'neutral'}>{p.status}</Badge>
            </li>
          ))}
        </ol>
      </Section>
    </Page>
  );
}
