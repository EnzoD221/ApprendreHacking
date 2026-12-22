'use client';

import { useCallback, useEffect, useState } from 'react';
import { CHAOS_LABELS, type LabBlocker, type LabServiceState, type LabState, type LabView } from '@mjh/shared';
import { Badge, Button, ErrorBox, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** Panneau « Lab Docker » (Phase 5) : démarrer, arrêter, réinitialiser les cibles d'une room et voir leurs adresses. */

export const LAB_STATE_LABELS: Record<LabState, { label: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  running: { label: 'Démarré', tone: 'ok' },
  partial: { label: 'Incomplet', tone: 'warn' },
  stopped: { label: 'Arrêté', tone: 'neutral' },
};
const SERVICE_STATES: Record<LabServiceState, { label: string; tone: 'ok' | 'danger' | 'neutral' }> = {
  running: { label: 'En marche', tone: 'ok' },
  stopped: { label: 'Tombé', tone: 'danger' },
  missing: { label: 'Non créé', tone: 'neutral' },
};

const POLL_MS = 5000;

export function LabHelp({ blocker, message }: { blocker: LabBlocker; message: string }) {
  return (
    <div role="alert" className="rounded-md bg-warn/10 p-3 text-sm">
      <p className="text-warn">{message}</p>
      {blocker === 'lab_up' && <pre className="mt-2 rounded-md bg-well p-2 font-mono text-xs text-ink">pnpm lab:up</pre>}
      {blocker === 'docker' && <p className="mt-1 text-xs text-ink-2">Le reste du cockpit fonctionne sans Docker.</p>}
    </div>
  );
}

export function LabPanel({ slug, onOpenTerminal }: { slug: string; onOpenTerminal: () => void }) {
  const [lab, setLab] = useState<LabView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<'start' | 'stop' | 'reset' | null>(null);
  /** Choix du joueur ; null tant qu'il n'a rien modifié (on suit alors l'état réel du lab). */
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLab(await api.get<LabView>(`/rooms/${slug}/lab`));
      setError((e) => (e?.startsWith('API injoignable') ? null : e));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [slug]);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  if (!lab) return error ? <div className="p-4"><ErrorBox message={error} /></div> : <Loading />;

  const optional = lab.scenarios.filter((s) => !s.required);
  const current = new Set(optional.filter((s) => s.active).map((s) => s.id));
  const selection = chosen ?? current;
  const changed = lab.state !== 'stopped' && (selection.size !== current.size || [...selection].some((id) => !current.has(id)));
  const working = action !== null || lab.busy;

  const run = async (a: 'start' | 'stop' | 'reset') => {
    setAction(a);
    setError(null);
    try {
      setLab(await api.post<LabView>(`/rooms/${slug}/lab/${a}`, a === 'stop' ? {} : { scenarios: [...selection] }));
      if (a !== 'stop') setChosen(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      await load();
    } finally {
      setAction(null);
    }
  };
  const copy = async (ip: string) => {
    try {
      await navigator.clipboard.writeText(ip);
      setCopied(ip);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError('Copie refusée par le navigateur : sélectionne le texte à la main.');
    }
  };
  const toggle = (id: string) => {
    const next = new Set(selection);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const progress = { start: 'Démarrage…', stop: 'Arrêt…', reset: 'Réinitialisation…' };

  return (
    <div className="h-full space-y-6 overflow-y-auto p-4 sm:p-5" data-testid="lab-panel" data-state={lab.state}>
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Lab Docker</h2>
        <span role="status" aria-label="État du lab">
          <Badge tone={LAB_STATE_LABELS[lab.state].tone}>{action ? progress[action] : LAB_STATE_LABELS[lab.state].label}</Badge>
        </span>
        {lab.startedAt && <span className="text-xs text-ink-3">depuis le {formatDateTime(lab.startedAt)}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          {lab.state === 'stopped' ? (
            <Button variant="primary" disabled={working || lab.blocker !== null} onClick={() => void run('start')}>Démarrer le lab</Button>
          ) : (
            <>
              {lab.state === 'running' && <Button variant="primary" disabled={working} onClick={onOpenTerminal}>Ouvrir le terminal</Button>}
              <Button disabled={working || lab.blocker !== null} onClick={() => void run('reset')}>Réinitialiser</Button>
              <Button variant="danger" disabled={working || lab.docker !== 'ok'} onClick={() => void run('stop')}>Arrêter</Button>
            </>
          )}
        </div>
      </header>

      {lab.blocker && <LabHelp blocker={lab.blocker} message={lab.message} />}
      {!lab.blocker && lab.state === 'partial' && !working && <p className="text-sm text-warn">{lab.message}</p>}
      {error && <ErrorBox message={error} />}

      <section aria-label="Cibles">
        <h3 className="border-b border-line pb-1.5 font-semibold">Cibles</h3>
        <ul className="divide-y divide-line">
          {lab.services.map((s) => (
            <li key={s.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="min-w-40 font-medium">{s.title}</span>
              <code className="font-mono text-xs text-ink-2">{s.hostname}</code>
              {s.ip ? (
                <span className="flex items-center gap-1">
                  <code className="font-mono text-xs text-ink">{s.ip}</code>
                  <Button variant="ghost" size="sm" aria-label={`Copier l'adresse ${s.ip}`} onClick={() => void copy(s.ip!)}>
                    {copied === s.ip ? 'Copié' : 'Copier'}
                  </Button>
                </span>
              ) : (
                <span className="text-xs text-ink-3">Réseau interne, adresse à trouver</span>
              )}
              <span className="ml-auto"><Badge tone={SERVICE_STATES[s.state].tone}>{SERVICE_STATES[s.state].label}</Badge></span>
            </li>
          ))}
        </ul>
      </section>

      {lab.scenarios.length > 0 && (
        <section aria-label="Conditions de la mission">
          <h3 className="mb-3 border-b border-line pb-1.5 font-semibold">Conditions de la mission</h3>
          <ul className="space-y-2">
            {lab.scenarios.map((s) => (
              <li key={s.id}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={s.required || selection.has(s.id)}
                    disabled={s.required || working}
                    onChange={() => toggle(s.id)}
                    aria-label={s.title}
                  />
                  <span>
                    <span className="font-medium">{s.title}</span> <Badge tone="info">{CHAOS_LABELS[s.kind]}</Badge>{' '}
                    <span className="text-xs text-ink-3">{s.required ? 'inclus dans la mission' : 'facultatif'}</span>
                    <span className="block text-xs text-ink-2">{s.description}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {changed && <p className="mt-2 text-xs text-warn">Clique sur « Réinitialiser » pour appliquer ce changement.</p>}
        </section>
      )}

      <p className="text-xs text-ink-3">
        Les cibles n&apos;ont ni accès à Internet ni port ouvert sur ton PC : seule l&apos;AttackBox peut les joindre.
        « Arrêter » supprime les conteneurs du lab, mais ta progression est conservée.
      </p>
    </div>
  );
}
