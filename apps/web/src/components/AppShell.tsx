'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useHotkeys } from '@/lib/hooks';
import { Button, Kbd } from './ui';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', key: 'D' },
  { href: '/roadmap', label: 'Roadmap', key: 'R' },
  { href: '/rooms', label: 'Rooms', key: 'M' },
  { href: '/labs', label: 'Labs', key: 'L' },
  { href: '/notes', label: 'Carnet', key: 'C' },
  { href: '/cheatsheet', label: 'Cheat-sheet', key: 'K' },
  { href: '/reports', label: 'Rapports', key: 'G' },
];

export const SHORTCUTS: [string, string][] = [
  ['Alt+1 … Alt+9', 'Onglets du panneau droit (outils de la room, Terminal, Cheat-sheet, Rapport)'],
  ['Alt+N', 'Ouvrir / fermer les notes de mission'],
  ['Alt+H', "Indice suivant de la tâche active"],
  ['Ctrl+Entrée', 'Valider la réponse (dans le champ)'],
  ['Alt+P', 'Pause / reprise du chronomètre'],
  ...NAV.map((n): [string, string] => [`Alt+${n.key}`, `Aller à ${n.label}`]),
  ['Ctrl+Entrée (Repeater)', 'Renvoyer la requête du Repeater'],
  ['Ctrl+Maj+C (terminal)', 'Copier la sélection du terminal'],
  ['?', 'Afficher cette aide'],
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const nav = useRef<HTMLElement>(null);

  // Sur mobile, la barre défile : garde la page courante visible.
  useEffect(() => {
    const el = nav.current;
    const current = el?.querySelector<HTMLElement>('[aria-current]');
    if (el && current) el.scrollLeft = current.offsetLeft - el.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  useHotkeys([
    { combo: '?', handler: () => setHelp((h) => !h) },
    { combo: 'alt+d', handler: () => router.push('/dashboard') },
    { combo: 'alt+r', handler: () => router.push('/roadmap') },
    { combo: 'alt+m', handler: () => router.push('/rooms') },
    { combo: 'alt+l', handler: () => router.push('/labs') },
    { combo: 'alt+c', handler: () => router.push('/notes') },
    { combo: 'alt+k', handler: () => router.push('/cheatsheet') },
    { combo: 'alt+g', handler: () => router.push('/reports') },
  ]);

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 flex-wrap items-stretch justify-between border-b border-line px-4 sm:h-12 sm:flex-nowrap sm:px-6">
        <Link href="/dashboard" className="flex h-10 items-center font-semibold tracking-tight sm:mr-8 sm:h-auto">
          MonJeuHack
        </Link>
        <nav ref={nav} aria-label="Navigation principale" className="order-last -mx-4 flex w-[calc(100%+2rem)] min-w-0 px-1.5 sm:order-none sm:mx-0 sm:w-auto sm:flex-1 sm:px-0 [scrollbar-width:none] overflow-x-auto overflow-y-hidden">
          {NAV.map((n) => {
            const active = pathname === n.href || pathname.startsWith(`${n.href}/`);
            return (
              <Link
                key={n.href}
                href={n.href}
                title={`Alt+${n.key}`}
                aria-current={active ? 'page' : undefined}
                className={`flex shrink-0 items-center border-b-2 px-2.5 pt-0.5 pb-1.5 text-sm transition-colors sm:pb-0 ${active ? 'border-accent text-ink' : 'border-transparent text-ink-2 hover:text-ink'}`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={() => setHelp(true)}
          title="Raccourcis clavier (?)"
          aria-label="Raccourcis clavier"
          className="ml-2 size-8 shrink-0 self-center rounded-md text-sm text-ink-2 transition-colors hover:bg-panel-2 hover:text-ink"
        >
          ?
        </button>
      </header>
      <main className="min-h-0 flex-1">{children}</main>

      {help && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" onClick={() => setHelp(false)} role="presentation">
          <div role="dialog" aria-modal="true" aria-label="Raccourcis clavier" className="max-h-full w-full max-w-lg overflow-y-auto rounded-lg border border-line bg-panel p-5" onClick={(e) => e.stopPropagation()}>
            <header className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Raccourcis clavier</h2>
              <Button variant="ghost" size="sm" onClick={() => setHelp(false)}>Fermer</Button>
            </header>
            <dl className="divide-y divide-line text-sm">
              {SHORTCUTS.map(([k, d]) => (
                <div key={k} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[1fr_auto]">
                  <dt className="text-ink-2">{d}</dt>
                  <dd><Kbd>{k}</Kbd></dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
      <EscapeCloser active={help} onClose={() => setHelp(false)} />
    </div>
  );
}

function EscapeCloser({ active, onClose }: { active: boolean; onClose: () => void }) {
  useHotkeys(active ? [{ combo: 'escape', handler: onClose, inInputs: true }] : []);
  return null;
}
