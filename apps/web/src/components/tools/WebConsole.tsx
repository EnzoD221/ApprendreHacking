'use client';

import { useEffect, useState } from 'react';
import type { EventView, WebSimRequest, WebSimResponse } from '@mjh/shared';
import { Badge, Button, ErrorBox } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

interface HistoryEntry {
  method: WebSimRequest['method'];
  target: string;
  status: number;
  at: string;
}

/**
 * Console HTTP brute (ancêtre du Repeater). Les requêtes partent vers le SIMULATEUR en mémoire
 * de l'API : aucune requête réseau réelle n'est émise.
 */
export function WebConsole({ slug, events, onActivity }: { slug: string; events: EventView[]; onActivity: () => void }) {
  const [method, setMethod] = useState<WebSimRequest['method']>('GET');
  const [target, setTarget] = useState('/download?file=facture-2026-01.pdf');
  const [res, setRes] = useState<WebSimResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  useEffect(() => {
    api
      .get<{ state: { history?: HistoryEntry[] } }>(`/rooms/${slug}/tools/web_console`)
      .then((r) => setHistory(r.state.history ?? []))
      .catch(() => undefined);
  }, [slug]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<WebSimResponse>('/sim/web-waf/request', { method, target, headers: {}, body: '' });
      setRes(r);
      const next = [{ method, target, status: r.status, at: new Date().toISOString() }, ...history].slice(0, 30);
      setHistory(next);
      void api.put(`/rooms/${slug}/tools/web_console`, { state: { history: next } }).catch(() => undefined);
      onActivity();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const wafEvents = events.filter((e) => e.kind === 'waf_block' || e.kind === 'scope_violation').slice(0, 6);

  return (
    <div className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4">
      <form
        className="flex flex-wrap gap-2 sm:flex-nowrap"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <select aria-label="Méthode HTTP" value={method} onChange={(e) => setMethod(e.target.value as WebSimRequest['method'])} className="rounded-md border border-line bg-panel px-2 font-mono text-sm">
          <option>GET</option>
          <option>HEAD</option>
          <option>POST</option>
        </select>
        <div className="order-last flex w-full min-w-0 items-center rounded-md border border-line bg-panel focus-within:border-accent sm:order-none sm:w-auto sm:flex-1">
          <span className="pl-2 font-mono text-xs text-ink-3">https://10.10.20.9:8443</span>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            aria-label="Cible brute (chemin et paramètres)"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent px-1 py-1.5 font-mono text-sm focus-visible:outline-none"
          />
        </div>
        <Button type="submit" variant="primary" disabled={busy || !target.trim()}>
          Envoyer
        </Button>
      </form>
      <p className="-mt-3 text-xs text-ink-3">
        La cible est envoyée <strong>telle quelle</strong>, sans encodage automatique. Le simulateur est local : rien ne part sur le réseau.
      </p>

      {error && <ErrorBox message={error} />}

      {res && (
        <section aria-label="Réponse" className="rounded-md bg-well">
          <header className="flex items-center gap-2 border-b border-line px-3 py-2 font-mono text-sm">
            <Badge tone={res.status === 0 ? 'danger' : res.status < 300 ? 'ok' : res.status < 500 ? 'warn' : 'danger'}>
              {res.status === 0 ? 'NON ENVOYÉE' : `${res.status} ${res.statusText}`}
            </Badge>
            <span className="text-xs text-ink-3">{res.durationMs} ms</span>
          </header>
          {Object.keys(res.headers).length > 0 && (
            <pre className="border-b border-line px-3 py-2 font-mono text-xs text-ink-2">
              {Object.entries(res.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}
            </pre>
          )}
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-xs">{res.body || '(corps vide)'}</pre>
        </section>
      )}

      <Decoder />

      <div className="grid gap-3 md:grid-cols-2 md:gap-6">
        <section aria-label="Historique">
          <h3 className="mb-1 text-sm font-semibold">Historique</h3>
          <ul className="space-y-1">
            {history.map((h, i) => (
              <li key={i}>
                <button type="button" onClick={() => { setMethod(h.method); setTarget(h.target); }} className="flex w-full gap-2 truncate rounded px-1.5 py-1 text-left font-mono text-xs hover:bg-panel-2" title="Recharger cette requête">
                  <span className={h.status === 200 ? 'text-ok' : h.status === 403 ? 'text-warn' : 'text-ink-3'}>{h.status || '—'}</span>
                  <span className="truncate">{h.method} {h.target}</span>
                </button>
              </li>
            ))}
            {history.length === 0 && <li className="text-xs text-ink-3">Aucune requête.</li>}
          </ul>
        </section>
        <section aria-label="Journal du WAF">
          <h3 className="mb-1 text-sm font-semibold">Journal ShieldGate</h3>
          <ul className="space-y-1 font-mono text-xs">
            {wafEvents.map((e) => (
              <li key={e.id} className="truncate text-ink-2" title={String(e.detail['target'] ?? e.detail['host'] ?? '')}>
                <span className={e.kind === 'scope_violation' ? 'text-danger' : 'text-warn'}>{String(e.detail['rule'] ?? 'HORS-SCOPE')}</span>{' '}
                {String(e.detail['target'] ?? e.detail['host'] ?? '')}
              </li>
            ))}
            {wafEvents.length === 0 && <li className="text-ink-3">Aucun blocage.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Decoder() {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const run = (fn: (s: string) => string) => {
    try {
      setOutput(fn(input));
    } catch {
      setOutput('Entrée invalide pour cette opération.');
    }
  };
  const b64enc = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  const b64dec = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0)));
  return (
    <section aria-label="Décodeur">
      <h3 className="mb-1 text-sm font-semibold">Décodeur</h3>
      <textarea value={input} onChange={(e) => setInput(e.target.value)} aria-label="Entrée du décodeur" rows={2} spellCheck={false} className="w-full rounded-md border border-line bg-panel p-2 font-mono text-xs" />
      <div className="my-1.5 flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => run(encodeURIComponent)}>URL encoder</Button>
        <Button size="sm" onClick={() => run(decodeURIComponent)}>URL décoder</Button>
        <Button size="sm" onClick={() => run(b64enc)}>Base64 encoder</Button>
        <Button size="sm" onClick={() => run(b64dec)}>Base64 décoder</Button>
        <Button size="sm" variant="ghost" onClick={() => setInput(output)} disabled={!output}>Réutiliser le résultat</Button>
      </div>
      <pre aria-live="polite" className="min-h-[1.5rem] whitespace-pre-wrap break-all rounded-md bg-well p-2 font-mono text-xs">{output}</pre>
    </section>
  );
}
