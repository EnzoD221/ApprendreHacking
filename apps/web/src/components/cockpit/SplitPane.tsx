'use client';

import { useCallback, useRef, type ReactNode } from 'react';
import { useLocalStorage } from '@/lib/hooks';

/**
 * Deux panneaux redimensionnables ; la largeur est mémorisée (préférence locale).
 * Sous 1024 px, un seul panneau est visible : `pane` dit lequel.
 */
export function SplitPane({ left, right, pane }: { left: ReactNode; right: ReactNode; pane: 'left' | 'right' }) {
  const [pct, setPct] = useLocalStorage('mjh.split', 42);
  const container = useRef<HTMLDivElement>(null);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const el = container.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const move = (ev: PointerEvent) => {
        const next = ((ev.clientX - rect.left) / rect.width) * 100;
        setPct(Math.min(70, Math.max(25, Math.round(next))));
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    },
    [setPct],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') setPct(Math.max(25, pct - 2));
    if (e.key === 'ArrowRight') setPct(Math.min(70, pct + 2));
  };

  return (
    <div ref={container} className="flex h-full min-h-0">
      <div className={`min-h-0 w-full overflow-hidden lg:block lg:w-[var(--split)] ${pane === 'left' ? '' : 'hidden'}`} style={{ '--split': `${pct}%` } as React.CSSProperties}>
        {left}
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={pct}
        aria-valuemin={25}
        aria-valuemax={70}
        aria-label="Redimensionner les panneaux (flèches gauche/droite)"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        className="relative hidden w-px shrink-0 cursor-col-resize bg-line transition-colors after:absolute after:inset-y-0 after:-left-1.5 after:z-10 after:w-3 hover:bg-accent lg:block"
      />
      <div className={`min-h-0 min-w-0 flex-1 overflow-hidden lg:block ${pane === 'right' ? '' : 'hidden'}`}>{right}</div>
    </div>
  );
}
