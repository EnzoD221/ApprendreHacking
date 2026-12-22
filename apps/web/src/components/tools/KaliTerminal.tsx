'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import type { TerminalServerMessage, TerminalSessionTicket, TerminalStatus } from '@mjh/shared';
import { Button, Kbd } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

/**
 * Terminal Kali du cockpit : xterm.js ⇄ WebSocket (/api/terminal/ws, relayé par Next vers l'API)
 * ⇄ `docker exec` dans l'AttackBox. Aucun shell n'est ouvert sur l'hôte.
 */

export interface KaliTerminalHandle {
  /** Insère du texte au prompt (sans Entrée) et donne le focus au terminal. */
  insert(text: string): void;
}

type Phase = 'checking' | 'blocked' | 'connecting' | 'connected' | 'closed';

interface Props {
  roomSlug: string | null;
  /** Appelé pour chaque commande journalisée (ex. rafraîchir le journal en cas de sortie de scope). */
  onCommand?: (cmd: { command: string; scopeViolation: boolean }) => void;
  /** Obstacle de lab reconnu dans la sortie : il vient d'être ajouté au journal de la room. */
  onObstacle?: (title: string) => void;
}

const THEME = {
  background: '#0d1012',
  foreground: '#e4e8ea',
  cursor: '#4fbdd3',
  selectionBackground: '#4fbdd344',
  black: '#121517',
  red: '#ec7d72',
  green: '#7cbf8c',
  yellow: '#d9a94a',
  blue: '#7fb0e0',
  magenta: '#c9a9dd',
  cyan: '#74d0e2',
  white: '#e4e8ea',
  brightBlack: '#869198',
};

/** Raccourcis du cockpit à ne PAS envoyer au shell (Alt+1..9, Alt+N/H/P, navigation). */
function isCockpitHotkey(e: KeyboardEvent): boolean {
  if (!e.altKey || e.ctrlKey || e.metaKey) return false;
  return /^(Digit|Numpad)[1-9]$/.test(e.code) || ['KeyN', 'KeyH', 'KeyP', 'KeyD', 'KeyR', 'KeyM', 'KeyC', 'KeyK', 'KeyG', 'KeyL'].includes(e.code);
}

export const KaliTerminal = forwardRef<KaliTerminalHandle, Props>(function KaliTerminal({ roomSlug, onCommand, onObstacle }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<XTerm | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;
  const onObstacleRef = useRef(onObstacle);
  onObstacleRef.current = onObstacle;
  const [phase, setPhase] = useState<Phase>('checking');
  const [status, setStatus] = useState<TerminalStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = useCallback((msg: object) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg));
  }, []);

  useImperativeHandle(ref, () => ({
    insert(text: string) {
      if (phase !== 'connected') return;
      send({ type: 'input', data: text });
      term.current?.focus();
    },
  }), [phase, send]);

  const [xtermReady, setXtermReady] = useState(false);
  const alive = useRef(true);

  /**
   * Instance xterm.js, chargée dynamiquement (elle dépend de `window`). Le drapeau « cancelled »
   * évite une double instance quand React (StrictMode) monte/démonte/remonte le composant.
   */
  useEffect(() => {
    let cancelled = false;
    let instance: XTerm | null = null;
    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (cancelled || !host.current) return;
      const t = new Terminal({
        cursorBlink: true,
        fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
        fontSize: 13,
        scrollback: 5000,
        theme: THEME,
      });
      const f = new FitAddon();
      t.loadAddon(f);
      t.open(host.current);
      t.attachCustomKeyEventHandler((e) => {
        if (isCockpitHotkey(e)) return false;
        // Ctrl+Maj+C : copier la sélection (Ctrl+C reste « interrompre » pour le shell).
        if (e.type === 'keydown' && e.ctrlKey && e.shiftKey && e.code === 'KeyC' && t.hasSelection()) {
          void navigator.clipboard?.writeText(t.getSelection());
          return false;
        }
        return true;
      });
      t.onData((data) => send({ type: 'input', data }));
      t.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }));
      instance = t;
      term.current = t;
      fit.current = f;
      setXtermReady(true);
    })();
    return () => {
      cancelled = true;
      instance?.dispose();
      term.current = null;
      fit.current = null;
    };
  }, [send]);

  const safeFit = () => {
    try {
      fit.current?.fit();
    } catch {
      /* panneau masqué : on réajustera au prochain redimensionnement */
    }
  };

  const connect = useCallback(async () => {
    setError(null);
    setPhase('connecting');
    try {
      const t = term.current;
      if (!t) return;
      safeFit();
      const { ticket, wsPath } = await api.post<TerminalSessionTicket>('/terminal/sessions', {
        roomSlug,
        cols: Math.max(20, t.cols),
        rows: Math.max(5, t.rows),
      });
      if (!alive.current) return;
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const socket = new WebSocket(`${proto}://${window.location.host}/api${wsPath}?ticket=${encodeURIComponent(ticket)}`);
      ws.current?.close();
      ws.current = socket;
      socket.onmessage = (ev) => {
        const msg = JSON.parse(String(ev.data)) as TerminalServerMessage;
        switch (msg.type) {
          case 'ready':
            setPhase('connected');
            t.focus();
            break;
          case 'output':
            t.write(msg.data);
            break;
          case 'command':
            onCommandRef.current?.(msg);
            if (msg.scopeViolation) {
              // Le message arrive avant le prompt suivant : il s'affiche proprement entre la sortie et le prompt.
              const nl = t.buffer.active.cursorX === 0 ? '' : '\r\n';
              t.write(`${nl}\x1b[1;31m[cockpit] ⚠ Cible hors scope : incident ajouté au journal de la room.\x1b[0m\r\n`);
            }
            break;
          case 'obstacle':
            // Arrive après le prompt : l'écrire dans le terminal casserait la ligne en cours.
            onObstacleRef.current?.(msg.title);
            break;
          case 'error':
            t.write(`\r\n\x1b[31m[cockpit] ${msg.message}\x1b[0m\r\n`);
            break;
          case 'exit':
            t.write(`\r\n\x1b[33m[cockpit] ${msg.reason}\x1b[0m\r\n`);
            break;
          case 'pong':
            break;
        }
      };
      socket.onclose = () => {
        if (ws.current === socket) {
          ws.current = null;
          setPhase('closed');
        }
      };
      socket.onerror = () => setError('Connexion WebSocket impossible (API arrêtée ?).');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      setPhase('closed');
    }
  }, [roomSlug]);

  const check = useCallback(async () => {
    setPhase('checking');
    setError(null);
    try {
      const s = await api.get<TerminalStatus>('/terminal/status');
      setStatus(s);
      if (s.attackbox === 'running') await connect();
      else setPhase('blocked');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      setPhase('blocked');
    }
  }, [connect]);

  const startBox = async () => {
    setBusy(true);
    try {
      setStatus(await api.post<TerminalStatus>('/terminal/attackbox/start'));
      await check();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // Vérification initiale dès que xterm est prêt.
  useEffect(() => {
    if (xtermReady) void check();
  }, [xtermReady, check]);

  // Démontage : fermer le WebSocket termine le shell dans le conteneur.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ws.current?.close();
      ws.current = null;
    };
  }, []);

  // Ajustement à la taille du panneau (split-pane, fenêtre, onglet réaffiché).
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (el.offsetWidth > 0 && el.offsetHeight > 0) safeFit();
      }, 80);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Battement de cœur : évite qu'un proxy ferme une session inactive.
  useEffect(() => {
    if (phase !== 'connected') return;
    const id = setInterval(() => send({ type: 'ping' }), 30_000);
    return () => clearInterval(id);
  }, [phase, send]);

  const dot =
    phase === 'connected' ? 'bg-ok' : phase === 'connecting' || phase === 'checking' ? 'bg-warn' : 'bg-danger';
  const label =
    phase === 'connected'
      ? 'Connecté · operator@attackbox'
      : phase === 'connecting'
        ? 'Connexion…'
        : phase === 'checking'
          ? 'Vérification de Docker…'
          : phase === 'closed'
            ? 'Session terminée'
            : 'AttackBox indisponible';

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="kali-terminal" data-phase={phase}>
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-xs">
        <span className={`size-1.5 rounded-full ${dot}`} aria-hidden />
        <span className="text-ink-2" role="status">{label}</span>
        <span className="ml-auto hidden text-ink-3 lg:inline">
          Copier : <Kbd>Ctrl+Maj+C</Kbd> · Coller : <Kbd>Ctrl+V</Kbd>
        </span>
        {phase === 'connected' && (
          <Button variant="ghost" size="sm" onClick={() => term.current?.clear()}>
            Effacer l’écran
          </Button>
        )}
        {(phase === 'closed' || phase === 'connected') && (
          <Button variant="ghost" size="sm" onClick={() => void connect()}>
            Nouvelle session
          </Button>
        )}
      </div>

      {phase === 'blocked' && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="max-w-lg text-sm">
            <h2 className="text-lg font-semibold">Terminal indisponible</h2>
            <p className="mt-2 text-ink-2">{error ?? status?.message ?? 'Statut inconnu.'}</p>
            {status?.attackbox === 'missing' && (
              <pre className="mt-3 rounded-md bg-well p-3 font-mono text-xs text-ink">pnpm lab:up</pre>
            )}
            {status?.docker === 'unavailable' && (
              <p className="mt-2 text-xs text-ink-3">
                Le terminal a besoin de Docker Desktop (moteur WSL 2). Le reste du cockpit fonctionne sans.
              </p>
            )}
            <div className="mt-4 flex gap-2">
              {status?.attackbox === 'stopped' && (
                <Button variant="primary" disabled={busy} onClick={() => void startBox()}>
                  Démarrer l’AttackBox
                </Button>
              )}
              <Button onClick={() => void check()}>Revérifier</Button>
            </div>
          </div>
        </div>
      )}
      {error && phase !== 'blocked' && (
        <p role="alert" className="border-b border-line bg-danger/10 px-3 py-1.5 text-xs text-danger">
          {error}
        </p>
      )}
      <div
        ref={host}
        className={`min-h-0 flex-1 bg-well p-1.5 ${phase === 'blocked' ? 'hidden' : ''}`}
        aria-label="Terminal Kali"
      />
    </div>
  );
});
