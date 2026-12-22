'use client';

import { useState } from 'react';
import type { CommandLogView, CommandStatView } from '@mjh/shared';
import { Cheatsheets } from '@/components/tools/Cheatsheets';
import { Button, ErrorBox, Section } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';

/** Page /cheatsheet : toutes les fiches + les commandes réellement tapées dans le terminal. */
export default function CheatsheetPage() {
  const history = useApi<CommandLogView[]>('/terminal/history?limit=100');
  const stats = useApi<CommandStatView[]>('/terminal/stats');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clear = async () => {
    try {
      await api.del('/terminal/history');
      setConfirm(false);
      await Promise.all([history.reload(), stats.reload()]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  };

  return (
    <div className="h-full overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:overflow-hidden">
      <section className="flex min-h-0 flex-col lg:border-r lg:border-line" aria-label="Cheat-sheets">
        <header className="px-4 pt-6 pb-2 sm:px-6">
          <h1 className="text-2xl font-semibold">Cheat-sheets</h1>
          <p className="mt-1 text-ink-2">Les commandes utiles, avec le nombre de fois où tu les as tapées dans l’AttackBox.</p>
        </header>
        <div className="min-h-0 flex-1 sm:px-2">
          <Cheatsheets />
        </div>
      </section>

      <aside className="min-h-0 space-y-8 overflow-y-auto px-4 py-6 sm:px-6" aria-label="Commandes apprises">
        {error && <ErrorBox message={error} />}
        <Section title="Commandes apprises">
          {stats.data && stats.data.length > 0 ? (
            <ul className="space-y-1 font-mono text-sm">
              {stats.data.slice(0, 15).map((s) => (
                <li key={s.program} className="flex justify-between gap-2">
                  <span>{s.program}</span>
                  <span className="text-ink-3">{s.count}×</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">Aucune commande. Elles s’ajoutent quand tu utilises le terminal d’une room.</p>
          )}
        </Section>
        <Section
          title="Historique récent"
          actions={
            history.data && history.data.length > 0 ? (
              confirm ? (
                <span className="flex gap-1">
                  <Button variant="danger" size="sm" onClick={() => void clear()}>
                    Confirmer l’effacement
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>
                    Annuler
                  </Button>
                </span>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
                  Effacer
                </Button>
              )
            ) : null
          }
        >
          {history.data && history.data.length > 0 ? (
            <ol className="space-y-1.5 text-xs" data-testid="command-history">
              {history.data.map((c) => (
                <li key={c.id} className="border-b border-line pb-1.5">
                  <code className={`block break-all font-mono ${c.exitCode && c.exitCode !== 0 ? 'text-warn' : 'text-ink'}`}>$ {c.command}</code>
                  <span className="text-ink-3">
                    {new Date(c.createdAt).toLocaleString('fr-FR')} {c.roomSlug ? `· ${c.roomSlug}` : ''}
                    {c.exitCode !== null && c.exitCode !== 0 ? ` · code ${c.exitCode}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-3">Aucune commande journalisée.</p>
          )}
          <p className="mt-3 text-xs text-ink-3">
            Une commande précédée d’une espace n’est pas journalisée (HISTCONTROL=ignorespace).
          </p>
        </Section>
      </aside>
    </div>
  );
}
