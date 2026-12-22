'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DOMAIN_LABELS, ROOM_MODE_LABELS, TOOL_LABELS, UNIVERSAL_TOOLS, type EventView, type RoomDetail, type ToolId } from '@mjh/shared';
import { EventLog } from '@/components/cockpit/EventLog';
import { MissionTimer } from '@/components/cockpit/MissionTimer';
import { NotesEditor } from '@/components/cockpit/NotesEditor';
import { SplitPane } from '@/components/cockpit/SplitPane';
import { TaskCard, type TaskCardHandle } from '@/components/cockpit/TaskCard';
import { Markdown } from '@/components/Markdown';
import { ReportEditor } from '@/components/report/ReportEditor';
import { AdGraphView } from '@/components/tools/AdGraphView';
import { AgentTraceViewer } from '@/components/tools/AgentTraceViewer';
import { AiLabChat } from '@/components/tools/AiLabChat';
import { ArtifactViewer } from '@/components/tools/ArtifactViewer';
import { CampaignLab } from '@/components/tools/CampaignLab';
import { Cheatsheets } from '@/components/tools/Cheatsheets';
import { KaliTerminal, type KaliTerminalHandle } from '@/components/tools/KaliTerminal';
import { LabPanel } from '@/components/tools/LabPanel';
import { PcapViewer } from '@/components/tools/PcapViewer';
import { HttpProxy } from '@/components/tools/proxy/HttpProxy';
import { SastReview } from '@/components/tools/SastReview';
import { Siem } from '@/components/tools/Siem';
import { WebConsole } from '@/components/tools/WebConsole';
import { ErrorBox, Loading, Page, ProgressBar, tabClass } from '@/components/ui';
import { api } from '@/lib/api';
import { difficultyLabel } from '@/lib/format';
import { useApi, useHotkeys } from '@/lib/hooks';

type LeftTab = 'mission' | 'notes' | 'journal';

export default function CockpitPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data: room, error, reload } = useApi<RoomDetail>(`/rooms/${slug}`);
  const [events, setEvents] = useState<EventView[]>([]);
  const [leftTab, setLeftTab] = useState<LeftTab>('mission');
  // Sous 1024 px, un seul panneau est affiché à la fois.
  const [pane, setPane] = useState<'left' | 'right'>('left');
  const [rightTab, setRightTab] = useState<ToolId | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const cards = useRef(new Map<string, TaskCardHandle>());
  const terminal = useRef<KaliTerminalHandle>(null);
  // Le terminal reste monté une fois ouvert : changer d'onglet ne coupe pas la session.
  const [terminalOpened, setTerminalOpened] = useState(false);
  const [obstacle, setObstacle] = useState<string | null>(null);

  const loadEvents = useCallback(() => {
    api.get<EventView[]>(`/rooms/${slug}/events`).then(setEvents).catch(() => undefined);
  }, [slug]);
  useEffect(loadEvents, [loadEvents]);

  const refresh = useCallback(() => {
    void reload();
    loadEvents();
  }, [reload, loadEvents]);

  // Outils de la room, puis les outils universels : terminal, cheat-sheet (Phase 2) et rapport (Phase 3).
  const tabs: ToolId[] = useMemo(() => {
    const t = [...(room?.tools ?? [])];
    for (const extra of UNIVERSAL_TOOLS) if (!t.includes(extra)) t.push(extra);
    return t.slice(0, 9);
  }, [room]);
  const reportSource = useMemo(() => ({ roomSlug: slug }), [slug]);
  // Les outils à état (proxy, rapport) restent montés une fois ouverts, comme le terminal.
  const [opened, setOpened] = useState<Set<ToolId>>(new Set());
  useEffect(() => {
    if (rightTab) setOpened((o) => (o.has(rightTab) ? o : new Set(o).add(rightTab)));
  }, [rightTab]);
  const keep = (t: ToolId) => opened.has(t) || rightTab === t;

  useEffect(() => {
    if (rightTab === 'terminal') setTerminalOpened(true);
  }, [rightTab]);

  const insertInTerminal = useCallback((cmd: string) => {
    setRightTab('terminal');
    setPane('right');
    setTerminalOpened(true);
    // Laisse le temps au panneau de s'afficher avant d'insérer.
    setTimeout(() => terminal.current?.insert(cmd), 50);
  }, []);

  useEffect(() => {
    if (room && rightTab === null) setRightTab(tabs[0] ?? 'terminal');
  }, [room, rightTab, tabs]);

  // Tâche active par défaut : la première non résolue.
  const activeTask = room?.tasks.find((t) => t.key === activeKey) ?? room?.tasks.find((t) => t.status !== 'solved') ?? null;

  useHotkeys([
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ combo: `alt+${n}`, inInputs: true, handler: () => { if (tabs[n - 1]) { setRightTab(tabs[n - 1]!); setPane('right'); } } })),
    { combo: 'alt+n', inInputs: true, handler: () => setLeftTab((t) => (t === 'notes' ? 'mission' : 'notes')) },
    {
      combo: 'alt+h',
      inInputs: true,
      handler: () => {
        setLeftTab('mission');
        if (activeTask) cards.current.get(activeTask.key)?.nextHint();
      },
    },
  ]);

  if (error) {
    return (
      <Page>
        <ErrorBox message={error} />
        <Link href="/rooms" className="mt-3 inline-block text-sm text-accent hover:underline">Retour aux rooms</Link>
      </Page>
    );
  }
  if (!room) return <Loading />;

  const left = (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-line px-4 pt-3 sm:px-5">
        <div className="flex items-center justify-between gap-2 text-sm">
          <Link href="/rooms" className="text-ink-3 transition-colors hover:text-ink">← Rooms</Link>
          <MissionTimer slug={room.slug} activeTaskId={activeTask?.id ?? null} />
        </div>
        <h1 className="mt-1 text-xl leading-tight font-semibold">{room.title}</h1>
        <p className="mt-1 text-sm text-ink-3">
          {[DOMAIN_LABELS[room.domain], ROOM_MODE_LABELS[room.mode], difficultyLabel(room.difficulty)].join(' · ')}
        </p>
        <div className="mt-3 flex items-center gap-3 text-sm whitespace-nowrap text-ink-2">
          <ProgressBar value={room.tasksSolved} max={room.tasksTotal} label="Progression de la room" />
          <span className="tabular-nums">{room.xpEarned}/{room.xpTotal} XP</span>
        </div>
        <div className="mt-1.5 -ml-2.5 flex" role="tablist" aria-label="Panneau mission">
          {(['mission', 'notes', 'journal'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={leftTab === t} onClick={() => setLeftTab(t)} title={t === 'notes' ? 'Alt+N' : undefined} className={tabClass(leftTab === t)}>
              {t === 'mission' ? 'Mission' : t === 'notes' ? 'Notes' : `Journal (${events.length})`}
            </button>
          ))}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:px-5">
        {leftTab === 'mission' && (
          <div>
            <details open={room.tasksSolved === 0} className="mb-5">
              <summary className="font-semibold">Brief de mission</summary>
              <div className="mt-2"><Markdown>{room.briefMd}</Markdown></div>
            </details>

            {(room.scope.in.length > 0 || room.scope.out.length > 0) && (
              <section aria-label="Périmètre" className="mb-6 text-sm">
                <h2 className="mb-2 text-base font-semibold">Périmètre</h2>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
                  {room.scope.in.map((s) => (
                    <div key={s} className="contents">
                      <dt className="text-ok">autorisé</dt>
                      <dd className="break-words">{s}</dd>
                    </div>
                  ))}
                  {room.scope.out.map((s) => (
                    <div key={s} className="contents">
                      <dt className="text-danger">interdit</dt>
                      <dd className="break-words">{s}</dd>
                    </div>
                  ))}
                </dl>
                {room.scope.rules.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-4 text-ink-2 marker:text-ink-3">
                    {room.scope.rules.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}
              </section>
            )}

            {room.tasks.map((t) => (
              <TaskCard
                key={t.id}
                ref={(h) => {
                  if (h) cards.current.set(t.key, h);
                  else cards.current.delete(t.key);
                }}
                task={t}
                active={activeTask?.key === t.key}
                onActivate={() => setActiveKey(t.key)}
                onChanged={refresh}
              />
            ))}

            {room.tasksSolved === room.tasksTotal && (
              <p role="status" className="border-t border-line pt-5 text-ok">
                Room terminée : {room.xpEarned} XP. Les notions clés reviendront dans la revue espacée du dashboard.
              </p>
            )}
          </div>
        )}
        {leftTab === 'notes' && (
          <div className="h-full">
            <NotesEditor path={`/rooms/${room.slug}/notes`} autoFocus />
          </div>
        )}
        {leftTab === 'journal' && <EventLog events={events} />}
      </div>
    </div>
  );

  const right = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 [scrollbar-width:thin] overflow-x-auto overflow-y-hidden border-b border-line px-2 pt-1" role="tablist" aria-label="Outils">
        {tabs.map((t, i) => (
          <button key={t} type="button" role="tab" aria-selected={rightTab === t} title={`Alt+${i + 1}`} onClick={() => setRightTab(t)} className={tabClass(rightTab === t).replace('-mb-px ', '')}>
            {TOOL_LABELS[t]}
          </button>
        ))}
      </div>
      {obstacle && (
        <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 border-b border-line bg-warn/10 px-3 py-1.5 text-sm text-warn">
          <span>Obstacle rencontré : {obstacle}</span>
          <button
            type="button"
            className="underline"
            onClick={() => {
              setLeftTab('journal');
              setPane('left');
              setObstacle(null);
            }}
          >
            Lire la leçon
          </button>
          <button type="button" className="ml-auto" aria-label="Fermer" onClick={() => setObstacle(null)}>✕</button>
        </div>
      )}
      <div className="min-h-0 flex-1 bg-bg">
        {rightTab === 'lab' && <LabPanel slug={room.slug} onOpenTerminal={() => setRightTab('terminal')} />}
        {rightTab === 'artifacts' && <ArtifactViewer slug={room.slug} artifacts={room.artifacts} />}
        {rightTab === 'web_console' && <WebConsole slug={room.slug} events={events} onActivity={loadEvents} />}
        {rightTab === 'ai_chat' && <AiLabChat onActivity={loadEvents} />}
        {terminalOpened && (
          <div className={rightTab === 'terminal' ? 'h-full' : 'hidden'}>
            <KaliTerminal
              ref={terminal}
              roomSlug={room.slug}
              onCommand={(c) => {
                if (c.scopeViolation) loadEvents();
              }}
              onObstacle={(title) => {
                setObstacle(title);
                loadEvents();
              }}
            />
          </div>
        )}
        {rightTab === 'cheatsheet' && <Cheatsheets ids={room.cheatsheets} onInsert={insertInTerminal} compact />}
        {keep('http_proxy') && (
          <div className={rightTab === 'http_proxy' ? 'h-full' : 'hidden'}>
            <HttpProxy slug={room.slug} onActivity={loadEvents} />
          </div>
        )}
        {rightTab === 'siem' && <Siem slug={room.slug} />}
        {rightTab === 'pcap' && <PcapViewer slug={room.slug} />}
        {keep('sast') && (
          <div className={rightTab === 'sast' ? 'h-full' : 'hidden'}>
            <SastReview slug={room.slug} onActivity={loadEvents} />
          </div>
        )}
        {rightTab === 'agent_trace' && <AgentTraceViewer slug={room.slug} />}
        {keep('campaign') && (
          <div className={rightTab === 'campaign' ? 'h-full' : 'hidden'}>
            <CampaignLab slug={room.slug} onActivity={loadEvents} />
          </div>
        )}
        {rightTab === 'ad_graph' && <AdGraphView slug={room.slug} />}
        {rightTab === 'report' && <ReportEditor source={reportSource} compact />}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 border-b border-line lg:hidden" role="group" aria-label="Panneau affiché">
        {(['left', 'right'] as const).map((p) => (
          <button key={p} type="button" aria-pressed={pane === p} onClick={() => setPane(p)} className={`flex-1 py-2 text-sm font-medium transition-colors ${pane === p ? 'bg-panel-2 text-ink' : 'text-ink-3'}`}>
            {p === 'left' ? 'Consignes' : 'Outils'}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <SplitPane left={left} right={right} pane={pane} />
      </div>
    </div>
  );
}
