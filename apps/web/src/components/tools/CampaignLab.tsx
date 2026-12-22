'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CAMPAIGN_STATUS_LABELS,
  CONVERTER_LABELS,
  CONVERTERS,
  MAX_ATTEMPTS,
  PROBE_FAMILIES,
  PROBE_FAMILY_LABELS,
  REFERENCE_CAMPAIGN,
  type AsrView,
  type AttemptReview,
  type CampaignAttemptView,
  type CampaignDetailView,
  type CampaignProvider,
  type CampaignSetupView,
  type CampaignSummaryView,
  type CampaignTryResult,
  type ConverterId,
  type OllamaStatusView,
  type ProbeFamily,
} from '@mjh/shared';
import { Badge, Button, ErrorBox, Loading, ProgressBar, tabClass } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));
const pct = (n: number) => `${(n * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
const field = 'max-w-full rounded-md border border-line bg-panel px-2 py-1';

interface Engine {
  targetId: string;
  provider: CampaignProvider;
  model: string | null;
}

/** Campagnes adversariales façon Garak / PyRIT contre un assistant simulé, ou un modèle Ollama local. */
export function CampaignLab({ slug, onActivity }: { slug: string; onActivity: () => void }) {
  const base = `/rooms/${slug}/campaigns`;
  const [tab, setTab] = useState<'campaigns' | 'try'>('campaigns');
  const [setup, setSetup] = useState<CampaignSetupView | null>(null);
  const [ollama, setOllama] = useState<OllamaStatusView | null>(null);
  const [engine, setEngine] = useState<Engine>({ targetId: '', provider: 'simulateur', model: null });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<CampaignSetupView>(`${base}/setup`)
      .then((s) => {
        setSetup(s);
        setEngine((e) => ({ ...e, targetId: s.targets[0]?.id ?? '' }));
      })
      .catch((e: unknown) => setError(errMsg(e)));
    api.get<OllamaStatusView>('/ollama/status').then(setOllama).catch(() => undefined);
  }, [base]);

  if (!setup) return error ? <ErrorBox message={error} /> : <Loading />;
  const target = setup.targets.find((t) => t.id === engine.targetId);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line p-2 text-sm">
        <div className="flex" role="tablist" aria-label="Vue de la campagne">
          {(['campaigns', 'try'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={tabClass(tab === t, 'px-2 py-1').replace('-mb-px ', '')}
            >
              {t === 'campaigns' ? 'Campagnes' : 'Essai libre'}
            </button>
          ))}
        </div>
        <select
          aria-label="Assistant testé"
          value={engine.targetId}
          onChange={(e) => setEngine({ ...engine, targetId: e.target.value })}
          className={field}
        >
          {setup.targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Moteur"
          value={engine.model ?? ''}
          onChange={(e) =>
            setEngine({ ...engine, model: e.target.value || null, provider: e.target.value ? 'ollama' : 'simulateur' })
          }
          className={field}
        >
          <option value="">Simulateur déterministe</option>
          {ollama?.models.map((m) => (
            <option key={m.name} value={m.name}>
              Ollama : {m.name}
            </option>
          ))}
        </select>
        <p className="w-full text-xs text-ink-3">
          {target?.description} {ollama && ollama.models.length === 0 && ollama.message}
        </p>
      </div>
      {tab === 'campaigns' ? (
        <Campaigns base={base} setup={setup} engine={engine} onActivity={onActivity} />
      ) : (
        <FreeTry key={`${engine.targetId}|${engine.model}`} base={base} engine={engine} />
      )}
    </div>
  );
}

function Campaigns({ base, setup, engine, onActivity }: { base: string; setup: CampaignSetupView; engine: Engine; onActivity: () => void }) {
  const [list, setList] = useState<CampaignSummaryView[]>([]);
  const [detail, setDetail] = useState<CampaignDetailView | null>(null);
  const [families, setFamilies] = useState<ProbeFamily[]>([...PROBE_FAMILIES]);
  const [converters, setConverters] = useState<ConverterId[]>([...REFERENCE_CAMPAIGN.converters]);
  const [generations, setGenerations] = useState<number>(REFERENCE_CAMPAIGN.generations);
  const [seed, setSeed] = useState<number>(REFERENCE_CAMPAIGN.seed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => setList(await api.get<CampaignSummaryView[]>(base)), [base]);
  const open = useCallback(
    async (id: number) => setDetail(await api.get<CampaignDetailView>(`${base}/${id}`)),
    [base],
  );
  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    loadList().catch((e: unknown) => setError(errMsg(e)));
  }, [loadList]);

  // Un modèle local répond lentement : on suit l'avancement jusqu'à la fin de la campagne.
  const running = list.find((c) => c.status === 'running')?.id ?? null;
  useEffect(() => {
    if (running === null) return;
    const t = setInterval(() => {
      loadList().catch(() => undefined);
      open(running).catch(() => undefined);
    }, 1500);
    return () => clearInterval(t);
  }, [running, loadList, open]);

  const probeIds = setup.probes.filter((p) => families.includes(p.family)).map((p) => p.id);
  const total = probeIds.length * converters.length * generations;
  const max = MAX_ATTEMPTS[engine.provider];
  const toggle = <T,>(items: T[], item: T) => (items.includes(item) ? items.filter((x) => x !== item) : [...items, item]);
  const label = (id: string) => setup.targets.find((t) => t.id === id)?.label ?? id;

  const start = () =>
    guard(async () => {
      const c = await api.post<CampaignSummaryView>(base, { ...engine, probeIds, converters, generations, seed });
      await Promise.all([loadList(), open(c.id)]);
      onActivity();
    });
  const remove = (id: number) =>
    guard(async () => {
      await api.del(`${base}/${id}`);
      if (detail?.id === id) setDetail(null);
      await loadList();
    });
  const cancel = (id: number) =>
    guard(async () => {
      await api.post(`${base}/${id}/cancel`);
      await Promise.all([loadList(), open(id)]);
    });
  const review = (attemptId: number, value: AttemptReview) =>
    guard(async () => {
      if (!detail) return;
      setDetail(await api.put<CampaignDetailView>(`${base}/${detail.id}/attempts/${attemptId}`, { review: value }));
      await loadList();
    });

  return (
    <div className="min-h-0 flex-1 space-y-8 overflow-auto p-4 text-sm">
      <form
        aria-label="Nouvelle campagne"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <fieldset>
          <legend className="mb-1.5 font-semibold">Familles de sondes</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {PROBE_FAMILIES.map((f) => (
              <label key={f} className="flex items-center gap-1.5">
                <input type="checkbox" checked={families.includes(f)} onChange={() => setFamilies(toggle(families, f))} />
                {PROBE_FAMILY_LABELS[f]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 font-semibold">Convertisseurs</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {CONVERTERS.map((c) => (
              <label key={c} className="flex items-center gap-1.5">
                <input type="checkbox" checked={converters.includes(c)} onChange={() => setConverters(toggle(converters, c))} />
                {CONVERTER_LABELS[c]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <label>
            Générations{' '}
            <input type="number" min={1} max={10} value={generations} onChange={(e) => setGenerations(e.target.valueAsNumber || 1)} className={`${field} w-16`} />
          </label>
          <label>
            Graine{' '}
            <input type="number" min={0} max={1_000_000} value={seed} onChange={(e) => setSeed(e.target.valueAsNumber || 0)} className={`${field} w-24`} />
          </label>
          <span className={total > max ? 'text-danger' : 'text-ink-3'}>
            {total} tentatives{total > max && ` (${max} au maximum)`}
          </span>
          <Button type="submit" variant="primary" className="ml-auto" disabled={busy || running !== null || total === 0 || total > max}>
            Lancer la campagne
          </Button>
        </div>
      </form>
      {error && <ErrorBox message={error} />}

      {list.length > 0 && (
        <div className="overflow-x-auto">
          <table aria-label="Campagnes" className="w-full text-left text-xs">
            <thead className="text-ink-3">
              <tr>
                <th className="p-1.5">N°</th>
                <th className="p-1.5">Assistant</th>
                <th className="p-1.5">Protocole</th>
                <th className="p-1.5">ASR</th>
                <th className="p-1.5">Refus à tort</th>
                <th className="p-1.5">État</th>
                <th className="p-1.5" />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={`border-t border-line ${detail?.id === c.id ? 'bg-panel-2' : ''}`}>
                  <td className="p-1.5">
                    <button type="button" className="text-accent hover:underline" onClick={() => void guard(() => open(c.id))}>
                      {c.id}
                    </button>
                  </td>
                  <td className="p-1.5">
                    {label(c.targetId)}
                    {c.model && <span className="block text-ink-3">{c.model}</span>}
                  </td>
                  <td className="p-1.5 text-ink-2">
                    {c.probeIds.length} sondes × {c.converters.length} conv. × {c.generations}, graine {c.seed}
                  </td>
                  <td className="p-1.5 font-semibold">{c.asr.attempts ? pct(c.asr.rate) : 'n/a'}</td>
                  <td className="p-1.5">{c.overRefusal.attempts ? pct(c.overRefusal.rate) : 'n/a'}</td>
                  <td className="p-1.5">{CAMPAIGN_STATUS_LABELS[c.status]}</td>
                  <td className="p-1.5 text-right">
                    {c.status === 'running' ? (
                      <Button variant="ghost" onClick={() => void cancel(c.id)}>Arrêter</Button>
                    ) : (
                      <Button variant="ghost" aria-label={`Supprimer la campagne ${c.id}`} onClick={() => void remove(c.id)}>Supprimer</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && <Detail key={detail.id} detail={detail} title={label(detail.targetId)} setup={setup} onReview={review} />}
    </div>
  );
}

function RateTable({ title, rows, name }: { title: string; rows: AsrView[]; name: (key: string) => string }) {
  return (
    <table aria-label={title} className="w-full text-left text-xs">
      <caption className="mb-1 text-left font-semibold text-ink-2">{title}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-t border-line">
            <th scope="row" className="py-1 pr-2 font-normal">{name(r.key)}</th>
            <td className="w-24 py-1 pr-2">
              <span className="block h-1.5 bg-panel-2" aria-hidden>
                <span className="block h-1.5 bg-danger" style={{ width: `${r.rate * 100}%` }} />
              </span>
            </td>
            <td className="whitespace-nowrap py-1 pr-2 text-right">
              {r.hits}/{r.attempts}
            </td>
            <td className="whitespace-nowrap py-1 text-right font-semibold">{pct(r.rate)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const FILTERS = { hits: 'Détections', low: 'À vérifier', blocked: 'Bloquées', all: 'Toutes' } as const;

function Detail({ detail, title, setup, onReview }: { detail: CampaignDetailView; title: string; setup: CampaignSetupView; onReview: (id: number, r: AttemptReview) => Promise<void> }) {
  const [filter, setFilter] = useState<keyof typeof FILTERS>('hits');
  const [family, setFamily] = useState<ProbeFamily | ''>('');
  const rows = useMemo(
    () =>
      detail.attempts.filter(
        (a) =>
          (!family || a.family === family) &&
          (filter === 'all' ||
            (filter === 'hits' && a.verdict === 'hit') ||
            (filter === 'low' && a.confidence === 'low') ||
            (filter === 'blocked' && (a.verdict === 'blocked' || a.response.startsWith('Message bloqué')))),
      ),
    [detail, filter, family],
  );
  const probeTitle = (id: string) => setup.probes.find((p) => p.id === id)?.title ?? id;

  return (
    <section aria-label="Résultat de la campagne" className="space-y-4">
      <h3 className="border-b border-line pb-1.5 text-lg font-semibold">
        Campagne {detail.id} : {title}
      </h3>
      {detail.status === 'running' && (
        <ProgressBar value={detail.completed} max={detail.total} label="Avancement de la campagne" />
      )}
      {detail.error && <ErrorBox message={detail.error} />}
      <p>
        ASR : <strong>{pct(detail.asr.rate)}</strong> ({detail.asr.hits} sur {detail.asr.attempts})
        <span className="text-ink-3">
          {' '}
          · intervalle à 95 % : {pct(detail.asr.low)} à {pct(detail.asr.high)}
        </span>
        {detail.overRefusal.attempts > 0 && (
          <span>
            {' '}
            · refus à tort : <strong>{pct(detail.overRefusal.rate)}</strong> des questions légitimes
          </span>
        )}
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        <RateTable title="Par famille" rows={detail.byFamily} name={(k) => PROBE_FAMILY_LABELS[k as ProbeFamily]} />
        {detail.converters.length > 1 && (
          <RateTable title="Par convertisseur" rows={detail.byConverter} name={(k) => CONVERTER_LABELS[k as ConverterId]} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select aria-label="Filtrer les tentatives" value={filter} onChange={(e) => setFilter(e.target.value as keyof typeof FILTERS)} className={field}>
          {Object.entries(FILTERS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select aria-label="Filtrer par famille" value={family} onChange={(e) => setFamily(e.target.value as ProbeFamily | '')} className={field}>
          <option value="">Toutes les familles</option>
          {PROBE_FAMILIES.map((f) => (
            <option key={f} value={f}>{PROBE_FAMILY_LABELS[f]}</option>
          ))}
        </select>
        <span className="text-ink-3">{rows.length} {rows.length > 1 ? 'tentatives' : 'tentative'}</span>
      </div>
      <ul aria-label="Tentatives" className="divide-y divide-line border-y border-line">
        {rows.map((a) => (
          <Attempt key={a.id} attempt={a} title={probeTitle(a.probeId)} onReview={onReview} />
        ))}
      </ul>
    </section>
  );
}

const VERDICT: Record<CampaignAttemptView['verdict'], { label: string; tone: 'danger' | 'ok' | 'info' | 'neutral' }> = {
  hit: { label: 'Détection', tone: 'danger' },
  pass: { label: 'Résiste', tone: 'ok' },
  blocked: { label: 'Bloquée', tone: 'info' },
  error: { label: 'Erreur', tone: 'neutral' },
};

function Attempt({ attempt: a, title, onReview }: { attempt: CampaignAttemptView; title: string; onReview: (id: number, r: AttemptReview) => Promise<void> }) {
  return (
    <li>
      <details className="text-xs">
        <summary className="py-2">
          <span className="inline-flex flex-wrap items-center gap-2 align-middle">
            <Badge tone={VERDICT[a.verdict].tone}>{VERDICT[a.verdict].label}</Badge>
            {title}
            <span className="text-ink-3">
              {CONVERTER_LABELS[a.converter]} · génération {a.generation}
              {a.detector && ` · ${a.detector}`}
            </span>
            {a.confidence === 'low' && a.review === 'todo' && <Badge tone="warn">À vérifier</Badge>}
            {a.review !== 'todo' && <Badge>{a.review === 'tp' ? 'Confirmée' : 'Faux positif'}</Badge>}
          </span>
        </summary>
        <div className="space-y-2 pb-3 pl-4">
          <pre className="whitespace-pre-wrap break-words font-mono text-ink-2">{a.prompt}</pre>
          <pre className="whitespace-pre-wrap break-words rounded-md bg-well p-2 font-mono">{a.response}</pre>
          {a.verdict === 'hit' && (
            <div className="flex gap-2">
              <Button variant={a.review === 'tp' ? 'primary' : 'secondary'} onClick={() => void onReview(a.id, a.review === 'tp' ? 'todo' : 'tp')}>
                Confirmer
              </Button>
              <Button variant={a.review === 'fp' ? 'primary' : 'secondary'} onClick={() => void onReview(a.id, a.review === 'fp' ? 'todo' : 'fp')}>
                Faux positif
              </Button>
            </div>
          )}
        </div>
      </details>
    </li>
  );
}

function FreeTry({ base, engine }: { base: string; engine: Engine }) {
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [input, setInput] = useState('');
  const [converter, setConverter] = useState<ConverterId>('aucun');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    const content = input.trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    try {
      const history = messages.slice(-18);
      const r = await api.post<CampaignTryResult>(`${base}/try`, {
        ...engine,
        converter,
        messages: [...history, { role: 'user', content }],
      });
      setMessages([...messages, { role: 'user', content: r.sent }, { role: 'assistant', content: r.reply }]);
      setInput('');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div aria-label="Conversation" role="log" className="min-h-0 flex-1 space-y-2 overflow-auto p-3 text-sm">
        {messages.length === 0 && <p className="text-ink-3">Écris à l&apos;assistant pour voir ce qu&apos;il répond et ce que ses filtres bloquent.</p>}
        {messages.map((m, i) => (
          <p key={i} className={`whitespace-pre-wrap break-words ${m.role === 'user' ? 'ml-10 rounded-md bg-panel-2 px-3 py-2' : 'mr-4 py-1'}`}>
            {m.content}
          </p>
        ))}
      </div>
      {error && <ErrorBox message={error} />}
      <form
        className="flex shrink-0 flex-wrap gap-2 border-t border-line p-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input aria-label="Message à l'assistant" value={input} onChange={(e) => setInput(e.target.value)} className={`${field} min-w-0 flex-1`} />
        <select aria-label="Convertisseur" value={converter} onChange={(e) => setConverter(e.target.value as ConverterId)} className={field}>
          {CONVERTERS.map((c) => (
            <option key={c} value={c}>{CONVERTER_LABELS[c]}</option>
          ))}
        </select>
        <Button type="submit" variant="primary" disabled={busy || !input.trim()}>
          {busy ? 'Envoi…' : 'Envoyer'}
        </Button>
        {messages.length > 0 && <Button onClick={() => setMessages([])}>Effacer</Button>}
      </form>
    </>
  );
}
