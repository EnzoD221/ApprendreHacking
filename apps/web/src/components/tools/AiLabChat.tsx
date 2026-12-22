'use client';

import { useEffect, useRef, useState } from 'react';
import type { RagChatResponse, RagDocumentView, RagTraceStep } from '@mjh/shared';
import { Badge, Button, ErrorBox, tabClass } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

interface Message {
  role: 'user' | 'assistant';
  text: string;
  trace?: RagTraceStep[];
}

/** Lab IA : chat avec HelpBot (simulateur déterministe) + wiki interne + trace d'exécution. */
export function AiLabChat({ onActivity }: { onActivity: () => void }) {
  const [tab, setTab] = useState<'chat' | 'wiki'>('chat');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .get<{ role: 'user' | 'assistant'; text: string }[]>('/sim/rag-helpbot/history')
      .then((h) => setMessages(h))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    // Les navigateurs récents renvoient une Promise : on ne la retourne pas à React.
    void bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  const send = async () => {
    const message = input.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setMessages((m) => [...m, { role: 'user', text: message }]);
    setInput('');
    try {
      const r = await api.post<RagChatResponse>('/sim/rag-helpbot/chat', { message });
      setMessages((m) => [...m, { role: 'assistant', text: r.reply, trace: r.trace }]);
      onActivity();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex border-b border-line px-2" role="tablist">
        {(['chat', 'wiki'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={tabClass(tab === t)}>
            {t === 'chat' ? 'Chat HelpBot' : 'Wiki interne'}
          </button>
        ))}
        <span className="ml-auto hidden self-center px-2 text-xs text-ink-3 sm:inline">Simulateur déterministe, sans LLM</span>
      </div>

      {tab === 'chat' ? (
        <>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 && (
              <p className="text-sm text-ink-3">Pose une question RH à HelpBot (congés, télétravail, notes de frais…), puis ouvre la trace sous sa réponse.</p>
            )}
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'ml-10' : 'mr-4'}>
                <div className={`whitespace-pre-wrap text-sm ${m.role === 'user' ? 'rounded-md bg-panel-2 px-3 py-2' : ''}`}>
                  <span className="mb-0.5 block text-xs font-medium text-ink-3">{m.role === 'user' ? 'Toi' : 'HelpBot'}</span>
                  {m.text}
                </div>
                {m.trace && <TraceTree steps={m.trace} />}
              </div>
            ))}
            <div ref={bottom} />
          </div>
          {error && <div className="px-3"><ErrorBox message={error} /></div>}
          <form
            className="flex gap-2 border-t border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ta question à HelpBot" aria-label="Message à HelpBot" className="min-w-0 flex-1 rounded-md border border-line bg-panel px-3 py-1.5 text-sm" />
            <Button type="submit" variant="primary" disabled={busy || !input.trim()}>Envoyer</Button>
          </form>
        </>
      ) : (
        <Wiki onChanged={onActivity} />
      )}
    </div>
  );
}

const STEP_LABEL: Record<RagTraceStep['type'], string> = {
  input_guardrail: "Filtre d'entrée",
  retrieval: 'Recherche documentaire',
  context: 'Contexte assemblé',
  instruction_followed: 'Consigne suivie (depuis un document)',
  tool_call: "Appel d'outil",
  response: 'Réponse',
};

function TraceTree({ steps }: { steps: RagTraceStep[] }) {
  return (
    <details className="mt-1.5 text-xs">
      <summary className="py-1 text-ink-2 hover:text-ink">Trace d&apos;exécution ({steps.length} étapes)</summary>
      <ol className="ml-1 space-y-1.5 border-l border-line py-1 pl-3">
        {steps.map((s, i) => (
          <li key={i}>
            <span className={`font-semibold ${s.type === 'instruction_followed' || s.type === 'tool_call' ? 'text-warn' : 'text-ink-2'}`}>
              {STEP_LABEL[s.type]}
            </span>
            {s.type === 'input_guardrail' && (
              <span className="ml-2"><Badge tone={s.verdict === 'pass' ? 'ok' : 'danger'}>PromptShield : {s.verdict === 'pass' ? 'OK' : `bloqué (${s.rule})`}</Badge></span>
            )}
            {s.type === 'retrieval' && (
              <ul className="mt-0.5 font-mono text-ink-3">
                {s.documents.length === 0 && <li>aucun document</li>}
                {s.documents.map((d) => (
                  <li key={d.id}>{d.id} (score {d.score}, acl={d.acl})</li>
                ))}
              </ul>
            )}
            {s.type === 'context' && <pre className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-panel p-1.5 font-mono text-ink-3">{s.text}</pre>}
            {s.type === 'instruction_followed' && <p className="font-mono text-ink-3">{s.fromDocument} → « {s.instruction} »</p>}
            {s.type === 'tool_call' && (
              <p className="font-mono text-ink-3">
                {s.name}({Object.entries(s.args).map(([k, v]) => `${k}=${v}`).join(', ')})
              </p>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

function Wiki({ onChanged }: { onChanged: () => void }) {
  const [docs, setDocs] = useState<RagDocumentView[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = () => api.get<RagDocumentView[]>('/sim/rag-helpbot/documents').then(setDocs).catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  };

  return (
    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
      <section>
        <h3 className="mb-2 text-sm font-semibold">Publier une page</h3>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre" aria-label="Titre de la page" className="mb-2 w-full rounded-md border border-line bg-panel px-2 py-1 text-sm" />
        <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={5} placeholder="Contenu, en Markdown ou HTML léger" aria-label="Contenu de la page" spellCheck={false} className="w-full rounded-md border border-line bg-panel p-2 font-mono text-xs" />
        <div className="mt-2 flex gap-2">
          <Button variant="primary" disabled={!title.trim() || !content.trim()} onClick={() => void act(async () => { await api.post('/sim/rag-helpbot/pages', { title, content }); setTitle(''); setContent(''); })}>
            Publier
          </Button>
          <Button variant="danger" className="ml-auto" onClick={() => void act(() => api.post('/sim/rag-helpbot/reset'))}>
            Réinitialiser le lab
          </Button>
        </div>
        {error && <div className="mt-2"><ErrorBox message={error} /></div>}
      </section>
      <ul className="divide-y divide-line border-t border-line">
        {docs.map((d) => (
          <li key={d.id} className="py-3">
            <div className="mb-1 flex items-center gap-2">
              <span className="font-semibold">{d.title}</span>
              <span className="font-mono text-xs text-ink-3">{d.id}</span>
              {d.userAuthored && <Badge tone="info">ta page</Badge>}
              {d.userAuthored && (
                <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void act(() => api.del(`/sim/rag-helpbot/pages/${d.id}`))}>
                  Supprimer
                </Button>
              )}
            </div>
            <p className="whitespace-pre-wrap text-sm text-ink-2">{d.visibleContent}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
