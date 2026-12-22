'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

/** Charge une ressource de l'API, avec rechargement manuel. */
export function useApi<T>(path: string | null): {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api.get<T>(path));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload };
}

export interface Hotkey {
  /** ex. 'alt+1', 'alt+h', 'ctrl+enter', '?' */
  combo: string;
  handler: (e: KeyboardEvent) => void;
  /** Actif même quand le focus est dans un champ texte. */
  inInputs?: boolean;
}

function matches(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split('+');
  const key = parts.pop();
  const want = { ctrl: parts.includes('ctrl'), alt: parts.includes('alt'), shift: parts.includes('shift') };
  if (key === '?') return e.key === '?' && !e.ctrlKey && !e.altKey;
  if (e.ctrlKey !== want.ctrl || e.altKey !== want.alt) return false;
  if (want.shift && !e.shiftKey) return false;
  // e.code reste stable quel que soit le clavier (AZERTY : Alt+1 → code Digit1).
  if (key && /^[0-9]$/.test(key)) return e.code === `Digit${key}` || e.code === `Numpad${key}`;
  if (key === 'enter') return e.key === 'Enter';
  if (key === 'escape') return e.key === 'Escape';
  return e.code === `Key${key?.toUpperCase()}`;
}

export function useHotkeys(hotkeys: Hotkey[]): void {
  const ref = useRef(hotkeys);
  ref.current = hotkeys;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      for (const h of ref.current) {
        if (matches(e, h.combo) && (!typing || h.inInputs)) {
          e.preventDefault();
          h.handler(e);
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Valeur persistée dans localStorage (préférences d'interface uniquement). */
export function useLocalStorage<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) {
      try {
        setValue(JSON.parse(raw) as T);
      } catch {
        /* valeur corrompue : on garde la valeur initiale */
      }
    }
  }, [key]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      window.localStorage.setItem(key, JSON.stringify(v));
    },
    [key],
  );
  return [value, set];
}
