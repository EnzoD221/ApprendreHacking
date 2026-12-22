'use client';

import { useEffect, useRef, useState } from 'react';
import type { NoteView } from '@mjh/shared';
import { Markdown } from '@/components/Markdown';
import { api } from '@/lib/api';

/** Carnet Markdown avec sauvegarde automatique (debounce 800 ms). path = '/rooms/<slug>/notes' ou '/notes/global'. */
export function NotesEditor({ path, autoFocus = false }: { path: string; autoFocus?: boolean }) {
  const [body, setBody] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [preview, setPreview] = useState(false);
  const timer = useRef<number | null>(null);
  const latest = useRef('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<NoteView>(path)
      .then((n) => {
        if (!cancelled) {
          setBody(n.bodyMd);
          latest.current = n.bodyMd;
        }
      })
      .catch(() => !cancelled && setStatus('error'));
    return () => {
      cancelled = true;
    };
  }, [path]);

  const save = async (text: string) => {
    setStatus('saving');
    try {
      await api.put(path, { title: '', bodyMd: text });
      setStatus(latest.current === text ? 'saved' : 'saving');
    } catch {
      setStatus('error');
    }
  };

  const onChange = (text: string) => {
    setBody(text);
    latest.current = text;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(text), 800);
  };

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const label = { idle: '', saving: 'Enregistrement…', saved: 'Enregistré', error: "Échec de l'enregistrement" }[status];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-center gap-4 text-sm">
        <button type="button" onClick={() => setPreview(false)} aria-pressed={!preview} className={!preview ? 'text-accent' : 'text-ink-3 hover:text-ink'}>
          Éditer
        </button>
        <button type="button" onClick={() => setPreview(true)} aria-pressed={preview} className={preview ? 'text-accent' : 'text-ink-3 hover:text-ink'}>
          Aperçu
        </button>
        <span className={`ml-auto ${status === 'error' ? 'text-danger' : 'text-ink-3'}`} role="status">
          {label}
        </span>
      </div>
      {body === null ? (
        <p className="text-sm text-ink-3">Chargement…</p>
      ) : preview ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Markdown>{body || '_Carnet vide._'}</Markdown>
        </div>
      ) : (
        <textarea
          value={body}
          onChange={(e) => onChange(e.target.value)}
          autoFocus={autoFocus}
          spellCheck={false}
          aria-label="Notes Markdown"
          placeholder={'# Notes de mission\n\n- hôtes, ports, hypothèses…\n- commandes utiles\n- ce que j’ai appris'}
          className="min-h-0 flex-1 resize-none rounded-md border border-line bg-panel p-3 font-mono text-sm leading-relaxed placeholder:text-ink-3"
        />
      )}
    </div>
  );
}
