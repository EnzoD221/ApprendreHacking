'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import { useHotkeys } from '@/lib/hooks';

const FLUSH_EVERY_S = 30;

/**
 * Chronomètre de mission : se met en pause quand l'onglet est masqué ou sur demande (Alt+P),
 * et envoie le temps passé à l'API par paquets de 30 s (streak + temps par tâche).
 */
export function MissionTimer({ slug, activeTaskId }: { slug: string; activeTaskId: number | null }) {
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const pending = useRef(0);
  const taskRef = useRef(activeTaskId);
  taskRef.current = activeTaskId;

  useHotkeys([{ combo: 'alt+p', handler: () => setPaused((p) => !p) }]);

  useEffect(() => {
    const flush = () => {
      const seconds = Math.min(pending.current, 120);
      if (seconds < 1) return;
      pending.current = 0;
      void api.post(`/rooms/${slug}/heartbeat`, { taskId: taskRef.current, seconds }).catch(() => {
        /* hors-ligne : le temps est perdu, sans gravité */
      });
    };
    const id = window.setInterval(() => {
      if (paused || document.hidden) return;
      setElapsed((s) => s + 1);
      pending.current += 1;
      if (pending.current >= FLUSH_EVERY_S) flush();
    }, 1000);
    return () => {
      window.clearInterval(id);
      flush();
    };
  }, [slug, paused]);

  return (
    <button
      type="button"
      onClick={() => setPaused((p) => !p)}
      title={paused ? 'Reprendre le chronomètre (Alt+P)' : 'Mettre en pause (Alt+P)'}
      className={`rounded-md px-1.5 py-0.5 font-mono text-sm transition-colors hover:bg-panel-2 ${paused ? 'text-warn' : 'text-ink-2'}`}
    >
      {formatDuration(elapsed)}{paused && <span className="ml-2 font-sans">en pause</span>}
    </button>
  );
}
