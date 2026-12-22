'use client';

import Link from 'next/link';
import { useState } from 'react';
import { DOMAIN_LABELS, DOMAINS, type DailyActivityView, type DashboardView, type ReviewCardView } from '@mjh/shared';
import { EventLog } from '@/components/cockpit/EventLog';
import { Markdown } from '@/components/Markdown';
import { Button, ErrorBox, Loading, Page, ProgressBar, Section } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';

export default function DashboardPage() {
  const { data, error, loading, reload } = useApi<DashboardView>('/dashboard');
  if (error) return <Page><ErrorBox message={error} /></Page>;
  if (loading || !data) return <Loading />;

  const maxXp = Math.max(1, ...Object.values(data.xpByDomain));
  const { profile, inProgress, reviewsDue } = data;

  return (
    <Page>
      <h1 className="text-2xl font-semibold">Bonjour, {profile.displayName}</h1>
      <div className="mt-4 mb-10 flex flex-wrap gap-x-10 gap-y-3">
        <Stat label="XP total" value={String(profile.totalXp)} />
        <Stat label="Série en cours" value={`${profile.streakCurrent} j`} sub={`record ${profile.streakBest} j`} />
        <Stat label="À réviser" value={String(reviewsDue.length)} />
      </div>

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-10">
          <Section title="Rooms en cours" actions={<Link href="/rooms" className="text-sm text-accent hover:underline">Toutes les rooms</Link>}>
            {inProgress.length === 0 ? (
              <p className="max-w-[60ch] text-ink-2">
                Aucune room commencée. Pour découvrir le terminal, ouvre{' '}
                <Link href="/rooms/terminal-premier-contact" className="text-accent hover:underline">Premier contact</Link>.
              </p>
            ) : (
              <ul className="-mt-3 divide-y divide-line">
                {inProgress.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/rooms/${r.slug}`} className="group block py-3">
                      <span className="flex items-baseline justify-between gap-4">
                        <span className="text-lg font-medium transition-colors group-hover:text-accent">{r.title}</span>
                        <span className="shrink-0 text-sm text-ink-2">{r.tasksSolved} sur {r.tasksTotal} tâches</span>
                      </span>
                      <span className="mt-2 block"><ProgressBar value={r.tasksSolved} max={r.tasksTotal} label={r.title} /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Revue espacée">
            {reviewsDue.length === 0 ? (
              <p className="max-w-[60ch] text-ink-2">Rien à réviser aujourd&apos;hui. Les notions d&apos;une tâche résolue reviennent après 1 jour, puis 6, puis à intervalles croissants.</p>
            ) : (
              <ReviewCard key={reviewsDue[0]!.id} card={reviewsDue[0]!} remaining={reviewsDue.length} onDone={() => void reload()} />
            )}
          </Section>

          <Section title="Derniers obstacles">
            <EventLog events={data.recentEvents} />
          </Section>
        </div>

        <aside className="space-y-10">
          <Section title="XP par domaine">
            <ul className="space-y-3">
              {DOMAINS.map((d) => (
                <li key={d} className="text-sm">
                  <span className="flex justify-between gap-3">
                    <span className="text-ink-2">{DOMAIN_LABELS[d]}</span>
                    <span className="tabular-nums">{data.xpByDomain[d]}</span>
                  </span>
                  <span className="mt-1 block h-1 bg-panel-2">
                    <span className="block h-full bg-accent" style={{ width: `${(data.xpByDomain[d] / maxXp) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Activité, 12 semaines">
            <Heatmap today={profile.today} activity={data.activity} />
          </Section>
        </aside>
      </div>
    </Page>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-sm text-ink-3">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-ink-3">{sub}</p>}
    </div>
  );
}

/** Intensité séquentielle à une seule teinte (accent), du plus clair au plus soutenu. */
const LEVELS = ['bg-panel-2', 'bg-accent/25', 'bg-accent/50', 'bg-accent/75', 'bg-accent'];

function Heatmap({ today, activity }: { today: string; activity: DailyActivityView[] }) {
  const byDay = new Map(activity.map((a) => [a.day, a]));
  const end = new Date(`${today}T12:00:00Z`);
  // Grille colonnes = semaines (lundi en haut), 12 semaines.
  const offset = (end.getUTCDay() + 6) % 7;
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - offset - 7 * 11);
  const days: string[] = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const level = (a?: DailyActivityView) => {
    if (!a || (a.xp === 0 && a.minutes === 0)) return 0;
    const score = a.xp + a.minutes;
    return score < 15 ? 1 : score < 40 ? 2 : score < 80 ? 3 : 4;
  };
  const active = activity.filter((a) => a.xp > 0 || a.minutes > 0);

  return (
    <div>
      <div className="grid max-w-72 grid-flow-col grid-rows-7 gap-[3px]" style={{ gridTemplateColumns: 'repeat(12, minmax(0, 1fr))' }}>
        {days.map((day) => {
          const a = byDay.get(day);
          const text = a ? `${day} : ${a.xp} XP, ${a.tasksSolved} ${a.tasksSolved > 1 ? 'tâches' : 'tâche'}, ${a.minutes} min` : `${day} : aucune activité`;
          return <span key={day} title={text} aria-label={text} className={`aspect-square rounded-sm ${LEVELS[level(a)]}`} />;
        })}
      </div>
      <div className="mt-2 flex items-center gap-1 text-xs text-ink-3">
        moins {LEVELS.map((l) => <span key={l} className={`h-3 w-3 rounded-sm ${l}`} />)} plus
      </div>
      <details className="mt-2 text-xs text-ink-3">
        <summary className="cursor-pointer">Voir en tableau</summary>
        <table className="mt-1 w-full text-left">
          <thead><tr><th>Jour</th><th>XP</th><th>Tâches</th><th>Minutes</th></tr></thead>
          <tbody>
            {active.map((a) => <tr key={a.day}><td>{a.day}</td><td>{a.xp}</td><td>{a.tasksSolved}</td><td>{a.minutes}</td></tr>)}
            {active.length === 0 && <tr><td colSpan={4}>Aucune activité enregistrée.</td></tr>}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function ReviewCard({ card, remaining, onDone }: { card: ReviewCardView; remaining: number; onDone: () => void }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const grade = async (g: number) => {
    setBusy(true);
    try {
      await api.post(`/reviews/${card.id}/grade`, { grade: g });
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <p className="text-sm text-ink-3">{remaining} {remaining > 1 ? 'cartes' : 'carte'} à réviser</p>
      <p className="mt-1 text-lg font-medium">{card.concept}</p>
      {shown ? (
        <>
          <div className="mt-3"><Markdown>{card.answerMd}</Markdown></div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void grade(1)}>Oublié</Button>
            <Button disabled={busy} onClick={() => void grade(3)}>Difficile</Button>
            <Button disabled={busy} onClick={() => void grade(4)}>Bien</Button>
            <Button disabled={busy} onClick={() => void grade(5)}>Facile</Button>
          </div>
        </>
      ) : (
        <Button className="mt-3" onClick={() => setShown(true)}>Afficher la réponse</Button>
      )}
    </div>
  );
}
