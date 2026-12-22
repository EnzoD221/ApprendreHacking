'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getHeader,
  numberPayloads,
  parseRawRequest,
  RawHttpError,
  type IntruderMode,
  type IntruderResult,
  type IntruderRow,
  type ProxyExchangeView,
  type ProxyHistoryItem,
  type ProxyTargetView,
  type ReportFindingView,
} from '@mjh/shared';
import { Badge, Button, ErrorBox, Kbd, tabClass } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { Decoder } from './Decoder';
import { ResponseView, statusTone } from './ResponseView';
import { SafeHtml, type FormSubmission } from './SafeHtml';

type Sub = 'browser' | 'intercept' | 'history' | 'repeater' | 'intruder' | 'decoder';
const SUBS: { id: Sub; label: string }[] = [
  { id: 'browser', label: 'Navigateur' },
  { id: 'intercept', label: 'Interception' },
  { id: 'history', label: 'Historique' },
  { id: 'repeater', label: 'Repeater' },
  { id: 'intruder', label: 'Intruder' },
  { id: 'decoder', label: 'Décodeur' },
];

const errMsg = (e: unknown) =>
  e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e);

interface Pending {
  id: number;
  raw: string;
}

/**
 * Proxy HTTP pédagogique (façon Burp/ZAP) branché sur les cibles SIMULÉES de la room :
 * navigateur intégré → interception → historique → Repeater / Intruder. Tout passe par l'API,
 * qui contrôle le périmètre ; aucune requête réseau réelle n'est émise.
 */
export function HttpProxy({ slug, onActivity }: { slug: string; onActivity: () => void }) {
  const [sub, setSub] = useState<Sub>('browser');
  const [targets, setTargets] = useState<ProxyTargetView[]>([]);
  const [repeaterRaw, setRepeaterRaw] = useState('');
  const [intruderTpl, setIntruderTpl] = useState('');
  const [historyVersion, setHistoryVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  // Interception : file d'attente des requêtes du navigateur en attente de décision.
  const [intercept, setIntercept] = useState(false);
  const [queue, setQueue] = useState<Pending[]>([]);
  const resolvers = useRef(new Map<number, (raw: string | null) => void>());
  const nextId = useRef(1);

  useEffect(() => {
    api
      .get<ProxyTargetView[]>(`/rooms/${slug}/proxy/targets`)
      .then(setTargets)
      .catch(() => setTargets([]));
  }, [slug]);

  const send = useCallback(
    async (raw: string, source: 'browser' | 'repeater'): Promise<ProxyExchangeView> => {
      const ex = await api.post<ProxyExchangeView>(`/rooms/${slug}/proxy/send`, { raw, source });
      setHistoryVersion((v) => v + 1);
      if (ex.response.status === 0) onActivity();
      return ex;
    },
    [slug, onActivity],
  );

  /** Passe une requête du navigateur par l'interception si elle est active. */
  const gate = useCallback(
    (raw: string): Promise<string | null> => {
      if (!intercept) return Promise.resolve(raw);
      const id = nextId.current++;
      setQueue((q) => [...q, { id, raw }]);
      return new Promise((resolve) => resolvers.current.set(id, resolve));
    },
    [intercept],
  );

  const decide = (id: number, raw: string | null) => {
    resolvers.current.get(id)?.(raw);
    resolvers.current.delete(id);
    setQueue((q) => q.filter((p) => p.id !== id));
  };

  // Désactiver l'interception relâche toutes les requêtes en attente telles quelles.
  const toggleIntercept = () => {
    if (intercept) for (const p of queue) decide(p.id, p.raw);
    setIntercept(!intercept);
  };

  const toReport = async (historyId: number | null) => {
    if (historyId === null) return;
    try {
      const f = await api.post<ReportFindingView>(`/rooms/${slug}/report/from-proxy`, {
        historyId,
      });
      setNotice(
        `Ajouté au rapport de la room : « ${f.title} ». Complète-le dans l'onglet Rapport.`,
      );
    } catch (e) {
      setNotice(errMsg(e));
    }
  };

  const toRepeater = (raw: string) => {
    setRepeaterRaw(raw);
    setSub('repeater');
  };
  const toIntruder = (raw: string) => {
    setIntruderTpl(raw);
    setSub('intruder');
  };

  if (targets.length === 0) {
    return (
      <p className="p-4 text-sm text-ink-3">
        Cette room n&apos;a pas de cible web simulée : le proxy n&apos;a rien à intercepter.
      </p>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className="flex shrink-0 flex-wrap items-center border-b border-line px-2"
        role="tablist"
        aria-label="Modules du proxy"
      >
        {SUBS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={sub === s.id}
            onClick={() => setSub(s.id)}
            className={tabClass(sub === s.id, 'px-2 py-1.5 text-sm')}
          >
            {s.label}
            {s.id === 'intercept' && queue.length > 0 && (
              <span className="ml-1.5 text-xs font-semibold text-warn">
                {queue.length}
              </span>
            )}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 px-2 py-1 text-sm">
          <input
            type="checkbox"
            checked={intercept}
            onChange={toggleIntercept}
            aria-label="Interception activée"
          />
          <span className={intercept ? 'text-warn' : 'text-ink-3'}>
            Interception {intercept ? 'ON' : 'OFF'}
          </span>
        </label>
      </div>
      {notice && (
        <p
          role="status"
          className="flex items-center gap-2 border-b border-line bg-panel-2 px-3 py-1.5 text-sm"
        >
          {notice}
          <button type="button" className="ml-auto underline" onClick={() => setNotice(null)}>
            OK
          </button>
        </p>
      )}
      <div className="min-h-0 flex-1">
        <div className={sub === 'browser' ? 'h-full' : 'hidden'}>
          <Browser
            targets={targets}
            send={send}
            gate={gate}
            intercepting={intercept}
            onShowIntercept={() => setSub('intercept')}
          />
        </div>
        {sub === 'intercept' && (
          <Intercept
            queue={queue}
            intercept={intercept}
            onDecide={decide}
            onToggle={toggleIntercept}
          />
        )}
        {sub === 'history' && (
          <History
            slug={slug}
            version={historyVersion}
            onRepeater={toRepeater}
            onIntruder={toIntruder}
            onReport={toReport}
          />
        )}
        <div className={sub === 'repeater' ? 'h-full' : 'hidden'}>
          <Repeater
            raw={repeaterRaw}
            setRaw={setRepeaterRaw}
            send={send}
            defaultHost={targets[0]!.host}
            onIntruder={toIntruder}
            onReport={toReport}
          />
        </div>
        <div className={sub === 'intruder' ? 'h-full' : 'hidden'}>
          <Intruder
            slug={slug}
            template={intruderTpl}
            setTemplate={setIntruderTpl}
            defaultHost={targets[0]!.host}
            onRepeater={toRepeater}
          />
        </div>
        {sub === 'decoder' && <Decoder />}
      </div>
    </div>
  );
}

/* ---------------- Navigateur intégré ---------------- */

function splitUrl(url: string): { host: string; path: string } | null {
  const m = /^https?:\/\/([^/?#\s]+)([^#\s]*)$/i.exec(url.trim());
  if (!m) return null;
  return { host: m[1]!, path: m[2] || '/' };
}

function Browser({
  targets,
  send,
  gate,
  intercepting,
  onShowIntercept,
}: {
  targets: ProxyTargetView[];
  send: (raw: string, source: 'browser') => Promise<ProxyExchangeView>;
  gate: (raw: string) => Promise<string | null>;
  intercepting: boolean;
  onShowIntercept: () => void;
}) {
  const first = targets[0]!;
  const [url, setUrl] = useState(`${first.baseUrl}${first.startPath}`);
  const [page, setPage] = useState<ProxyExchangeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  // Bocal à cookies par hôte (comme un vrai navigateur, la session suit les requêtes).
  const jar = useRef(new Map<string, Map<string, string>>());

  const cookieHeader = (host: string) => {
    const c = jar.current.get(host);
    return c && c.size > 0 ? [...c].map(([k, v]) => `${k}=${v}`).join('; ') : null;
  };

  const storeCookies = (host: string, headers: [string, string][]) => {
    for (const [k, v] of headers) {
      if (k.toLowerCase() !== 'set-cookie') continue;
      const [pair = '', ...attrs] = v.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const c = jar.current.get(host) ?? new Map<string, string>();
      const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '';
      if (expired) c.delete(name);
      else c.set(name, value);
      jar.current.set(host, c);
    }
  };

  const go = async (method: 'GET' | 'POST', fullUrl: string, body = '') => {
    const parts = splitUrl(fullUrl);
    if (!parts) {
      setError('Adresse invalide : attendu https://hôte/chemin');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let current = { method, host: parts.host, path: parts.path, body };
      for (let hop = 0; hop < 5; hop++) {
        const lines = [
          `${current.method} ${current.path} HTTP/1.1`,
          `Host: ${current.host}`,
          'User-Agent: MJH-Navigateur/1.0',
          'Accept: text/html,application/json;q=0.9,*/*;q=0.8',
        ];
        const cookie = cookieHeader(current.host);
        if (cookie) lines.push(`Cookie: ${cookie}`);
        if (current.method === 'POST')
          lines.push(
            'Content-Type: application/x-www-form-urlencoded',
            `Content-Length: ${new TextEncoder().encode(current.body).length}`,
          );
        const raw = `${lines.join('\n')}\n\n${current.body}`;
        setWaiting(intercepting);
        const released = await gate(raw);
        setWaiting(false);
        if (released === null) {
          setError('Requête abandonnée dans l’interception (Drop).');
          return;
        }
        const ex = await send(released, 'browser');
        const sentHost = getHeader(parseRawRequest(released).headers, 'host') ?? current.host;
        storeCookies(sentHost, ex.response.headers);
        setPage(ex);
        setUrl(`https://${sentHost}${ex.target}`);
        const location = getHeader(ex.response.headers, 'location');
        if (ex.response.status >= 300 && ex.response.status < 400 && location) {
          const next = location.startsWith('http')
            ? splitUrl(location)
            : { host: sentHost, path: location };
          if (!next) return;
          current = { method: 'GET', host: next.host, path: next.path, body: '' };
          continue;
        }
        return;
      }
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
      setWaiting(false);
    }
  };

  const host = splitUrl(url)?.host ?? first.host;
  const navigate = (href: string) =>
    void go(
      'GET',
      href.startsWith('http') ? href : `https://${host}${href.startsWith('/') ? '' : '/'}${href}`,
    );
  const submit = (f: FormSubmission) => {
    const qs = f.fields
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g, '+')}`)
      .join('&');
    const action = f.action || (page?.target.split('?')[0] ?? '/');
    const base = action.startsWith('http') ? action : `https://${host}${action}`;
    if (f.method === 'GET') void go('GET', `${base}${qs ? `?${qs}` : ''}`);
    else void go('POST', base, qs);
  };

  const ct = page ? (getHeader(page.response.headers, 'content-type') ?? '') : '';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="flex shrink-0 flex-wrap gap-2 border-b border-line p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void go('GET', url);
        }}
      >
        <Button
          variant="ghost"
          onClick={() => void go('GET', `${first.baseUrl}${first.startPath}`)}
          aria-label="Accueil"
        >
          ⌂
        </Button>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-label="Adresse"
          spellCheck={false}
          list="mjh-proxy-targets"
          className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1 font-mono text-sm"
        />
        <datalist id="mjh-proxy-targets">
          {targets.map((t) => (
            <option key={t.host} value={`${t.baseUrl}${t.startPath}`}>
              {t.label}
            </option>
          ))}
        </datalist>
        <Button type="submit" variant="primary" disabled={busy}>
          Aller
        </Button>
      </form>
      {waiting && (
        <p role="status" className="border-b border-line bg-warn/10 px-3 py-1.5 text-sm text-warn">
          Requête retenue par l&apos;interception.{' '}
          <button type="button" className="underline" onClick={onShowIntercept}>
            Ouvrir l&apos;interception
          </button>
        </p>
      )}
      {error && (
        <div className="p-2">
          <ErrorBox message={error} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {page && (
          <div className="flex items-center gap-2 border-b border-line px-3 py-1 text-xs text-ink-3">
            <Badge tone={statusTone(page.response.status)}>{page.response.status || '—'}</Badge>
            <span className="font-mono">
              {page.method} {page.target}
            </span>
            <span className="ml-auto">{page.response.length} o</span>
          </div>
        )}
        {page && page.response.status === 0 && (
          <div className="p-3">
            <ErrorBox message={`${page.response.statusText} : ${page.response.body}`} />
          </div>
        )}
        {page && page.response.status !== 0 && ct.includes('text/html') && (
          <div data-testid="browser-page" className="m-2 rounded bg-white p-3 text-neutral-900">
            <SafeHtml html={page.response.body} onNavigate={navigate} onSubmit={submit} />
          </div>
        )}
        {page && page.response.status !== 0 && !ct.includes('text/html') && (
          <pre
            data-testid="browser-page"
            className="m-2 whitespace-pre-wrap break-all rounded-md bg-well p-2 font-mono text-xs"
          >
            {page.response.body}
          </pre>
        )}
        {!page && !error && (
          <p className="p-4 text-sm text-ink-3">
            Saisis une adresse du périmètre (ex. {first.baseUrl}/), puis clique sur « Aller ». Tu
            retrouveras chaque requête dans l&apos;historique du proxy.
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------------- Interception ---------------- */

function Intercept({
  queue,
  intercept,
  onDecide,
  onToggle,
}: {
  queue: Pending[];
  intercept: boolean;
  onDecide: (id: number, raw: string | null) => void;
  onToggle: () => void;
}) {
  const head = queue[0] ?? null;
  const [draft, setDraft] = useState('');
  useEffect(() => setDraft(head?.raw ?? ''), [head]);
  if (!head) {
    return (
      <div className="space-y-2 p-4 text-sm text-ink-2">
        <p>
          {intercept
            ? 'Aucune requête en attente. Ouvre une page dans le navigateur intégré : sa requête s’arrêtera ici.'
            : 'L’interception est désactivée.'}
        </p>
        {!intercept && <Button onClick={onToggle}>Activer l&apos;interception</Button>}
        <p className="text-xs text-ink-3">
          Avant de transmettre une requête interceptée, tu peux changer ses paramètres, ses en-têtes
          ou son corps, comme le ferait un client malveillant.
        </p>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex items-center gap-2 text-xs text-ink-3">
        <span>Requête 1 / {queue.length} en attente</span>
        <div className="ml-auto flex gap-2">
          <Button variant="primary" onClick={() => onDecide(head.id, draft)}>
            Transmettre (Forward)
          </Button>
          <Button variant="danger" onClick={() => onDecide(head.id, null)}>
            Abandonner (Drop)
          </Button>
        </div>
      </div>
      <textarea
        aria-label="Requête interceptée"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        spellCheck={false}
        className="min-h-0 flex-1 rounded-md border border-warn/50 bg-bg p-2 font-mono text-xs"
      />
      <p className="text-xs text-ink-3">
        Astuce : si tu modifies le corps, l&apos;API recalcule Content-Length.
      </p>
    </div>
  );
}

/* ---------------- Historique ---------------- */

function History({
  slug,
  version,
  onRepeater,
  onIntruder,
  onReport,
}: {
  slug: string;
  version: number;
  onRepeater: (raw: string) => void;
  onIntruder: (raw: string) => void;
  onReport: (id: number) => void;
}) {
  const [items, setItems] = useState<ProxyHistoryItem[]>([]);
  const [selected, setSelected] = useState<ProxyExchangeView | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<ProxyHistoryItem[]>(`/rooms/${slug}/proxy/history`)
      .then(setItems)
      .catch((e: unknown) => setError(errMsg(e)));
  }, [slug]);
  useEffect(load, [load, version]);

  const open = async (id: number) => {
    try {
      setSelected(await api.get<ProxyExchangeView>(`/rooms/${slug}/proxy/history/${id}`));
    } catch (e) {
      setError(errMsg(e));
    }
  };
  const clear = async () => {
    await api.del(`/rooms/${slug}/proxy/history`).catch(() => undefined);
    setSelected(null);
    load();
  };

  const shown = items.filter(
    (i) =>
      !filter ||
      `${i.method} ${i.host}${i.target} ${i.status}`.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 gap-2 border-b border-line p-2">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filtrer (méthode, chemin, statut)…"
          aria-label="Filtrer l'historique"
          className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1 text-sm"
        />
        <Button variant="ghost" onClick={load}>
          ↻
        </Button>
        <Button variant="danger" onClick={() => void clear()} disabled={items.length === 0}>
          Vider
        </Button>
      </div>
      {error && <ErrorBox message={error} />}
      <div className="max-h-[40%] min-h-24 shrink-0 overflow-auto border-b border-line">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-panel text-left text-ink-3">
            <tr>
              <th className="px-2 py-1">#</th>
              <th className="px-2">Source</th>
              <th className="px-2">Méthode</th>
              <th className="px-2">Hôte</th>
              <th className="px-2">Chemin</th>
              <th className="px-2">Statut</th>
              <th className="px-2 text-right">Taille</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr
                key={i.id}
                onClick={() => void open(i.id)}
                className={`cursor-pointer font-mono hover:bg-panel-2 ${selected?.id === i.id ? 'bg-panel-2' : ''}`}
              >
                <td className="px-2 py-0.5 text-ink-3">{i.id}</td>
                <td className="px-2">{i.source}</td>
                <td className="px-2">{i.method}</td>
                <td className="px-2">{i.host}</td>
                <td className="max-w-[16rem] truncate px-2" title={i.target}>
                  {i.target}
                </td>
                <td className="px-2">
                  <Badge tone={statusTone(i.status)}>{i.status || 'bloqué'}</Badge>
                </td>
                <td className="px-2 text-right">{i.length}</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="p-3 text-center text-ink-3">
                  Historique vide.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {selected && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => onRepeater(selected.request)}>Envoyer au Repeater</Button>
            <Button onClick={() => onIntruder(selected.request)}>Envoyer à l&apos;Intruder</Button>
            <Button onClick={() => onReport(selected.id!)} disabled={selected.id === null}>
              Ajouter au rapport
            </Button>
          </div>
          <pre
            aria-label="Requête"
            className="whitespace-pre-wrap break-all rounded-md bg-well p-2 font-mono text-xs"
          >
            {selected.request}
          </pre>
          <ResponseView res={selected.response} />
        </div>
      )}
    </div>
  );
}

/* ---------------- Repeater ---------------- */

function Repeater({
  raw,
  setRaw,
  send,
  defaultHost,
  onIntruder,
  onReport,
}: {
  raw: string;
  setRaw: (v: string) => void;
  send: (raw: string, source: 'repeater') => Promise<ProxyExchangeView>;
  defaultHost: string;
  onIntruder: (raw: string) => void;
  onReport: (id: number | null) => void;
}) {
  const [ex, setEx] = useState<ProxyExchangeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const value = raw || `GET / HTTP/1.1\nHost: ${defaultHost}\n\n`;

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      parseRawRequest(value);
      setEx(await send(value, 'repeater'));
    } catch (e) {
      setError(e instanceof RawHttpError ? e.message : errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-2 p-2 xl:grid-cols-2 xl:grid-rows-1">
      <div className="flex min-h-0 flex-col gap-2">
        <div className="flex items-center gap-2">
          <Button variant="primary" onClick={() => void go()} disabled={busy}>
            Envoyer
          </Button>
          <Kbd>Ctrl+Entrée</Kbd>
          <Button variant="ghost" onClick={() => onIntruder(value)} className="ml-auto">
            → Intruder
          </Button>
          <Button variant="ghost" onClick={() => onReport(ex?.id ?? null)} disabled={!ex?.id}>
            → Rapport
          </Button>
        </div>
        <textarea
          aria-label="Requête du Repeater"
          value={value}
          onChange={(e) => setRaw(e.target.value)}
          onKeyDown={(e) => {
            if (e.ctrlKey && e.key === 'Enter') {
              e.preventDefault();
              void go();
            }
          }}
          spellCheck={false}
          className="min-h-0 flex-1 rounded-md bg-well p-2 font-mono text-xs"
        />
        {error && <ErrorBox message={error} />}
      </div>
      {ex ? (
        <ResponseView res={ex.response} />
      ) : (
        <p className="p-3 text-sm text-ink-3">
          Modifie la requête (chemin, paramètres, en-têtes, cookie), puis envoie-la autant de fois
          que nécessaire.
        </p>
      )}
    </div>
  );
}

/* ---------------- Intruder ---------------- */

type SortKey = 'index' | 'payload' | 'status' | 'length' | 'durationMs';

function Intruder({
  slug,
  template,
  setTemplate,
  defaultHost,
  onRepeater,
}: {
  slug: string;
  template: string;
  setTemplate: (v: string) => void;
  defaultHost: string;
  onRepeater: (raw: string) => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<IntruderMode>('sniper');
  const [kind, setKind] = useState<'numbers' | 'list'>('numbers');
  const [range, setRange] = useState({ from: '1', to: '10', step: '1', pad: '0' });
  const [list, setList] = useState('admin\ntest\nguest');
  const [grep, setGrep] = useState('');
  const [result, setResult] = useState<IntruderResult | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'index', desc: false });
  const [detail, setDetail] = useState<{ row: IntruderRow; ex: ProxyExchangeView } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const value = template || `GET /§1§ HTTP/1.1\nHost: ${defaultHost}\n\n`;
  const positions = Math.floor((value.split('§').length - 1) / 2);

  const addMarker = () => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    setTemplate(`${value.slice(0, s)}§${value.slice(s, e)}§${value.slice(e)}`);
  };

  const payloads = (): string[] => {
    if (kind === 'list')
      return list
        .split('\n')
        .map((l) => l.replace(/\r$/, ''))
        .filter((l) => l.length > 0);
    return numberPayloads(
      Number(range.from),
      Number(range.to),
      Number(range.step),
      Number(range.pad),
    );
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    setDetail(null);
    try {
      setResult(
        await api.post<IntruderResult>(`/rooms/${slug}/proxy/intruder`, {
          template: value,
          mode,
          payloads: payloads(),
          grep,
        }),
      );
    } catch (e) {
      setError(e instanceof RawHttpError ? e.message : errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const replay = async (row: IntruderRow) => {
    try {
      const ex = await api.post<ProxyExchangeView>(`/rooms/${slug}/proxy/intruder/replay`, {
        template: value,
        mode,
        payload: row.payload,
        position: row.position,
      });
      setDetail({ row, ex });
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const rows = useMemo(() => {
    if (!result) return [];
    const r = [...result.rows];
    r.sort((a, b) => {
      const va = a[sort.key];
      const vb = b[sort.key];
      const c =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb), 'fr', { numeric: true });
      return sort.desc ? -c : c;
    });
    return r;
  }, [result, sort]);

  const header = (key: SortKey, label: string) => (
    <th className="px-2 py-1">
      <button
        type="button"
        onClick={() =>
          setSort((s) => ({
            key,
            desc: s.key === key ? !s.desc : key !== 'index' && key !== 'payload',
          }))
        }
        className="hover:text-ink"
      >
        {label}
        {sort.key === key ? (sort.desc ? ' ▼' : ' ▲') : ''}
      </button>
    </th>
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-auto p-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button onClick={addMarker} title="Encadre la sélection avec des §">
          Ajouter §
        </Button>
        <Button variant="ghost" onClick={() => setTemplate(value.replace(/§/g, ''))}>
          Effacer les §
        </Button>
        <span className="text-ink-3">{positions} {positions > 1 ? 'positions' : 'position'}</span>
        <label className="ml-auto flex items-center gap-1">
          Mode
          <select
            aria-label="Mode d'attaque"
            value={mode}
            onChange={(e) => setMode(e.target.value as IntruderMode)}
            className="rounded-md border border-line bg-panel px-1 py-0.5"
          >
            <option value="sniper">Sniper (une position à la fois)</option>
            <option value="battering_ram">Bélier (même charge partout)</option>
          </select>
        </label>
      </div>
      <textarea
        ref={area}
        aria-label="Gabarit de l'Intruder"
        value={value}
        onChange={(e) => setTemplate(e.target.value)}
        spellCheck={false}
        className="h-32 shrink-0 rounded-md bg-well p-2 font-mono text-xs"
      />
      <fieldset className="flex flex-wrap items-end gap-2 text-xs">
        <legend className="mb-1.5 text-sm font-semibold">Charges utiles</legend>
        <select
          aria-label="Type de charges"
          value={kind}
          onChange={(e) => setKind(e.target.value as 'numbers' | 'list')}
          className="rounded-md border border-line bg-panel px-1 py-0.5"
        >
          <option value="numbers">Nombres</option>
          <option value="list">Liste</option>
        </select>
        {kind === 'numbers' ? (
          (['from', 'to', 'step', 'pad'] as const).map((f) => (
            <label key={f} className="flex flex-col">
              <span className="text-ink-3">
                {{ from: 'De', to: 'À', step: 'Pas', pad: 'Chiffres (0 = libre)' }[f]}
              </span>
              <input
                aria-label={{ from: 'De', to: 'À', step: 'Pas', pad: 'Chiffres' }[f]}
                value={range[f]}
                onChange={(e) => setRange({ ...range, [f]: e.target.value })}
                inputMode="numeric"
                className="w-24 rounded-md border border-line bg-panel px-1 py-0.5 font-mono"
              />
            </label>
          ))
        ) : (
          <textarea
            aria-label="Liste de charges (une par ligne)"
            value={list}
            onChange={(e) => setList(e.target.value)}
            className="h-20 min-w-48 flex-1 rounded-md border border-line bg-panel p-1 font-mono"
          />
        )}
        <label className="flex flex-col">
          <span className="text-ink-3">Grep (texte recherché)</span>
          <input
            aria-label="Grep"
            value={grep}
            onChange={(e) => setGrep(e.target.value)}
            className="w-40 rounded-md border border-line bg-panel px-1 py-0.5 font-mono"
          />
        </label>
        <Button
          variant="primary"
          onClick={() => void run()}
          disabled={busy || positions === 0}
          className="ml-auto"
        >
          {busy ? 'Attaque en cours…' : "Lancer l'attaque"}
        </Button>
      </fieldset>
      {error && <ErrorBox message={error} />}
      {result && (
        <div className="max-h-96 min-h-40 shrink-0 overflow-auto border-y border-line">
          <p className="border-b border-line px-2 py-1 text-xs text-ink-3">
            {result.total} requêtes (limite {result.limit}). Clique sur un en-tête pour trier, sur
            une ligne pour voir la réponse.
          </p>
          <table className="w-full text-xs" aria-label="Résultats de l'Intruder">
            <thead className="sticky top-0 bg-panel text-left text-ink-3">
              <tr>
                {header('index', '#')}
                {header('payload', 'Charge')}
                {header('status', 'Statut')}
                {header('length', 'Taille')}
                {header('durationMs', 'ms')}
                {grep && <th className="px-2">Grep</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.index}
                  onClick={() => void replay(r)}
                  className={`cursor-pointer font-mono hover:bg-panel-2 ${detail?.row.index === r.index ? 'bg-panel-2' : ''}`}
                >
                  <td className="px-2 py-0.5 text-ink-3">{r.index}</td>
                  <td className="px-2">{r.payload}</td>
                  <td className="px-2">
                    <Badge tone={statusTone(r.status)}>{r.status || r.error || '—'}</Badge>
                  </td>
                  <td className="px-2">{r.length}</td>
                  <td className="px-2">{r.durationMs}</td>
                  {grep && <td className="px-2">{r.grepMatch ? '✓' : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {detail && (
        <div className="flex shrink-0 flex-col gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-ink-3">Charge « {detail.row.payload} »</span>
            <Button
              variant="ghost"
              onClick={() => onRepeater(detail.ex.request)}
              className="ml-auto"
            >
              → Repeater
            </Button>
          </div>
          <ResponseView res={detail.ex.response} />
        </div>
      )}
    </div>
  );
}
