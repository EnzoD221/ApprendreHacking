'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AD_EDGE_INFO,
  layoutAdGraph,
  type AdAnalysisView,
  type AdEdge,
  type AdGraph,
  type AdNode,
  type AdNodeType,
} from '@mjh/shared';
import { Badge, Button, ErrorBox, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

const TYPE: Record<AdNodeType, { letter: string; label: string; color: string }> = {
  User: { letter: 'U', label: 'Utilisateur', color: 'var(--color-accent)' },
  Group: { letter: 'G', label: 'Groupe', color: 'var(--color-ink-2)' },
  Computer: { letter: 'M', label: 'Machine', color: 'var(--color-ink-2)' },
  OU: { letter: 'OU', label: "Unité d'organisation", color: 'var(--color-ink-3)' },
  GPO: { letter: 'GP', label: 'Stratégie (GPO)', color: 'var(--color-ink-3)' },
  Domain: { letter: 'D', label: 'Domaine', color: 'var(--color-ink)' },
};
const R = 17;

interface View {
  x: number;
  y: number;
  k: number;
}
interface Saved {
  removed: string[];
  avoid: boolean;
}

/** Graphe d'attaque Active Directory : plus court chemin, points de passage obligés, simulation de remédiation. */
export function AdGraphView({ slug }: { slug: string }) {
  const [name, setName] = useState<string | null>(null);
  const [graph, setGraph] = useState<AdGraph | null>(null);
  const [analysis, setAnalysis] = useState<AdAnalysisView | null>(null);
  const [from, setFrom] = useState('');
  const [avoid, setAvoid] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [pathIndex, setPathIndex] = useState(0);
  const [selected, setSelected] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const names = await api.get<string[]>(`/rooms/${slug}/ad-graph`);
        const first = names[0];
        if (!first) throw new ApiError(404, 'not_found', 'Aucun graphe dans cette room.');
        const [g, saved] = await Promise.all([
          api.get<AdGraph>(`/rooms/${slug}/ad-graph/${encodeURIComponent(first)}`),
          api.get<{ state: Partial<Saved> }>(`/rooms/${slug}/tools/ad_graph`),
        ]);
        const known = new Set(g.edges.map((e) => e.id));
        setRemoved((saved.state.removed ?? []).filter((id) => known.has(id)));
        setAvoid(saved.state.avoid ?? false);
        setFrom(g.nodes.find((n) => n.owned)?.id ?? '');
        setGraph(g);
        setName(first);
      } catch (e) {
        setError(errMsg(e));
      }
    })();
  }, [slug]);

  useEffect(() => {
    if (!name || !from) return;
    let stale = false;
    api
      .post<AdAnalysisView>(`/rooms/${slug}/ad-graph/${encodeURIComponent(name)}/analyze`, {
        from: [from],
        removedEdges: removed,
        avoidOutOfScope: avoid,
      })
      .then((a) => {
        if (stale) return;
        setAnalysis(a);
        setPathIndex(0);
        setError(null);
      })
      .catch((e: unknown) => !stale && setError(errMsg(e)));
    return () => {
      stale = true;
    };
  }, [slug, name, from, avoid, removed]);

  const save = (next: Saved) => {
    setRemoved(next.removed);
    setAvoid(next.avoid);
    api.put(`/rooms/${slug}/tools/ad_graph`, { state: next }).catch((e: unknown) => setError(errMsg(e)));
  };
  const toggleEdge = (id: string) =>
    save({ avoid, removed: removed.includes(id) ? removed.filter((x) => x !== id) : [...removed, id] });

  if (!graph) return error ? <ErrorBox message={error} /> : <Loading label="Chargement du graphe…" />;

  const path = analysis?.paths[pathIndex] ?? null;
  const nameOf = (id: string) => graph.nodes.find((n) => n.id === id)?.name ?? id;
  const edge = selected?.kind === 'edge' ? graph.edges.find((e) => e.id === selected.id) : undefined;
  const node = selected?.kind === 'node' ? graph.nodes.find((n) => n.id === selected.id) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line p-2 text-sm">
        <label className="flex items-center gap-2">
          Départ
          <select
            aria-label="Départ"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-md border border-line bg-panel px-2 py-1"
          >
            {graph.nodes
              .filter((n) => n.type === 'User' && n.enabled && !n.tier0)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                  {n.owned ? ' (compromis)' : ''}
                </option>
              ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={avoid} onChange={(e) => save({ removed, avoid: e.target.checked })} />
          Éviter le hors-périmètre
        </label>
        {removed.length > 0 && (
          <Button variant="ghost" className="ml-auto" onClick={() => save({ avoid, removed: [] })}>
            Rétablir {removed.length > 1 ? `les ${removed.length} relations` : 'la relation'}
          </Button>
        )}
      </div>
      {error && <ErrorBox message={error} />}

      {analysis && (
        <div role="status" aria-label="Résultat de l'analyse" className="shrink-0 border-b border-line px-3 py-2 text-sm">
          <p>
            {path ? (
              <>
                Plus court chemin vers le Tier 0 : <strong>{path.edges.length} relations</strong>
                {path.outOfScope && (
                  <span className="ml-2">
                    <Badge tone="danger">Passe par un actif hors périmètre</Badge>
                  </span>
                )}
              </>
            ) : (
              <strong className="text-ok">Aucun chemin de {nameOf(from)} vers le Tier 0.</strong>
            )}
            <span className="ml-3 text-ink-2">
              Comptes exposés : {analysis.exposedUsers.length} sur {analysis.totalUsers}
            </span>
          </p>
          {path && <p className="mt-1 text-xs text-ink-2">{path.nodes.map(nameOf).join(' → ')}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            {analysis.paths.length > 1 &&
              analysis.paths.map((_, i) => (
                <Button key={i} variant={i === pathIndex ? 'secondary' : 'ghost'} onClick={() => setPathIndex(i)}>
                  Chemin {i + 1}
                </Button>
              ))}
            {analysis.chokePoints.length > 0 && (
              <>
                <span className="text-ink-3">Points de passage obligés :</span>
                {analysis.chokePoints.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelected({ kind: 'edge', id })}
                    className="rounded-sm bg-panel-2 px-1.5 font-mono text-warn transition-colors hover:text-ink"
                  >
                    {id}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      <GraphCanvas
        graph={graph}
        removed={removed}
        pathNodes={path?.nodes ?? []}
        pathEdges={path?.edges ?? []}
        selected={selected?.id ?? null}
        onSelect={setSelected}
      />

      {(edge || node) && (
        <section aria-label="Détail de la sélection" className="max-h-[38%] shrink-0 overflow-auto border-t border-line p-3 text-sm">
          {edge && (
            <EdgeDetail edge={edge} nameOf={nameOf} removed={removed.includes(edge.id)} onToggle={() => toggleEdge(edge.id)} />
          )}
          {node && (
            <NodeDetail
              node={node}
              graph={graph}
              nameOf={nameOf}
              onEdge={(id) => setSelected({ kind: 'edge', id })}
              onStart={node.type === 'User' && node.enabled && !node.tier0 ? () => setFrom(node.id) : null}
            />
          )}
        </section>
      )}
    </div>
  );
}

function EdgeDetail({ edge, nameOf, removed, onToggle }: { edge: AdEdge; nameOf: (id: string) => string; removed: boolean; onToggle: () => void }) {
  const info = AD_EDGE_INFO[edge.type];
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="font-mono text-ink-3">{edge.id}</span>
        <strong>{edge.type}</strong>
        <span className="text-ink-2">
          {nameOf(edge.from)} → {nameOf(edge.to)}
        </span>
        <Button className="ml-auto" variant={removed ? 'secondary' : 'primary'} onClick={onToggle}>
          {removed ? 'Rétablir la relation' : 'Simuler la suppression'}
        </Button>
      </div>
      {edge.note && <p className="mb-2">{edge.note}</p>}
      <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1 text-ink-2">
        <dt className="text-ink-3">Signification</dt>
        <dd>{info.meaning}</dd>
        <dt className="text-ink-3">Détection</dt>
        <dd>{info.detection}</dd>
        <dt className="text-ink-3">Correction</dt>
        <dd>{info.remediation}</dd>
      </dl>
    </>
  );
}

function NodeDetail({ node, graph, nameOf, onEdge, onStart }: { node: AdNode; graph: AdGraph; nameOf: (id: string) => string; onEdge: (id: string) => void; onStart: (() => void) | null }) {
  const list = (title: string, edges: AdEdge[], other: 'from' | 'to') => (
    <div>
      <h4 className="text-xs text-ink-3">
        {title} ({edges.length})
      </h4>
      <ul>
        {edges.map((e) => (
          <li key={e.id}>
            <button type="button" className="text-left hover:underline" onClick={() => onEdge(e.id)}>
              <span className="font-mono text-xs text-ink-3">{e.id}</span> {e.type} · {nameOf(e[other])}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <strong>{node.name}</strong>
        <span className="text-ink-3">{TYPE[node.type].label}</span>
        {node.tier0 && <Badge tone="danger">Tier 0</Badge>}
        {node.owned && <Badge tone="warn">Compromis</Badge>}
        {node.outOfScope && <Badge tone="danger">Hors périmètre</Badge>}
        {node.hasSpn && <Badge>SPN</Badge>}
        {!node.enabled && <Badge>Désactivé</Badge>}
        {onStart && (
          <Button className="ml-auto" onClick={onStart}>
            Partir d&apos;ici
          </Button>
        )}
      </div>
      {node.note && <p className="mb-2">{node.note}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {list('Relations entrantes', graph.edges.filter((e) => e.to === node.id), 'from')}
        {list('Relations sortantes', graph.edges.filter((e) => e.from === node.id), 'to')}
      </div>
    </>
  );
}

function GraphCanvas({ graph, removed, pathNodes, pathEdges, selected, onSelect }: { graph: AdGraph; removed: string[]; pathNodes: string[]; pathEdges: string[]; selected: string | null; onSelect: (s: { kind: 'node' | 'edge'; id: string }) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const pos = useMemo(() => layoutAdGraph(graph), [graph]);

  const fit = useCallback(() => {
    const el = box.current;
    if (!el || el.clientWidth === 0) return;
    const pts = Object.values(pos);
    const w = Math.max(...pts.map((p) => p.x)) + 140;
    const h = Math.max(...pts.map((p) => p.y)) + 90;
    const k = Math.min(1.3, el.clientWidth / w, el.clientHeight / h);
    setView({ k, x: (el.clientWidth - w * k) / 2 + 70 * k, y: (el.clientHeight - h * k) / 2 + 35 * k });
  }, [pos]);
  // Recadre quand le panneau change de taille, tant que l'utilisateur n'a pas déplacé la vue.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    moved.current = false;
    const observer = new ResizeObserver(() => !moved.current && fit());
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit]);

  const zoom = useCallback((factor: number, at?: { x: number; y: number }) => {
    moved.current = true;
    setView((v) => {
      const el = box.current;
      const c = at ?? { x: (el?.clientWidth ?? 0) / 2, y: (el?.clientHeight ?? 0) / 2 };
      const k = Math.min(3, Math.max(0.25, v.k * factor));
      return { k, x: c.x - ((c.x - v.x) * k) / v.k, y: c.y - ((c.y - v.y) * k) / v.k };
    });
  }, []);

  useEffect(() => {
    // Écouteur natif : React enregistre « wheel » en mode passif, où preventDefault est ignoré.
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom]);

  const onPath = new Set(pathEdges);
  const nodesOnPath = new Set(pathNodes);
  const gone = new Set(removed);

  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden bg-well">
      <svg
        className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
        role="group"
        aria-label="Graphe Active Directory"
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          drag.current = { x: e.clientX - view.x, y: e.clientY - view.y };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          moved.current = true;
          setView((v) => ({ ...v, x: e.clientX - d.x, y: e.clientY - d.y }));
        }}
        onPointerUp={() => (drag.current = null)}
      >
        <defs>
          {(['line', 'warn'] as const).map((c) => (
            <marker key={c} id={`ad-arrow-${c}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0L8 4L0 8z" fill={c === 'warn' ? 'var(--color-warn)' : 'var(--color-ink-3)'} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {graph.edges.map((e) => {
            const a = pos[e.from]!;
            const b = pos[e.to]!;
            const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const ux = (b.x - a.x) / len;
            const uy = (b.y - a.y) / len;
            // Même colonne : l'arc contourne les nœuds intermédiaires.
            const bend = Math.abs(b.x - a.x) < 1 ? 46 : 0;
            const x1 = a.x + ux * R;
            const y1 = a.y + uy * R;
            const x2 = b.x - ux * (R + 3);
            const y2 = b.y - uy * (R + 3);
            const mx = (x1 + x2) / 2 + uy * bend;
            const my = (y1 + y2) / 2 - ux * bend;
            const d = `M${x1} ${y1}Q${mx} ${my} ${x2} ${y2}`;
            const hot = onPath.has(e.id);
            const show = hot || selected === e.id || selected === e.from || selected === e.to;
            return (
              <g
                key={e.id}
                role="button"
                tabIndex={0}
                aria-label={`Relation ${e.id} : ${e.type}`}
                className="cursor-pointer"
                onClick={() => onSelect({ kind: 'edge', id: e.id })}
                onKeyDown={(k) => k.key === 'Enter' && onSelect({ kind: 'edge', id: e.id })}
              >
                <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                <path
                  d={d}
                  fill="none"
                  stroke={hot ? 'var(--color-warn)' : selected === e.id ? 'var(--color-ink)' : 'var(--color-ink-3)'}
                  strokeWidth={hot || selected === e.id ? 2.5 : 1}
                  strokeDasharray={gone.has(e.id) ? '4 5' : undefined}
                  opacity={gone.has(e.id) ? 0.4 : hot || show ? 1 : 0.55}
                  markerEnd={`url(#ad-arrow-${hot ? 'warn' : 'line'})`}
                />
                {show && (
                  <text
                    x={(x1 + x2) / 4 + mx / 2}
                    y={(y1 + y2) / 4 + my / 2 - 5}
                    textAnchor="middle"
                    fontSize={10}
                    fill={hot ? 'var(--color-warn)' : 'var(--color-ink-2)'}
                    stroke="var(--color-well)"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {e.type}
                  </text>
                )}
              </g>
            );
          })}
          {graph.nodes.map((n) => {
            const p = pos[n.id]!;
            const t = TYPE[n.type];
            return (
              <g
                key={n.id}
                role="button"
                tabIndex={0}
                aria-label={`${t.label} ${n.name}`}
                transform={`translate(${p.x} ${p.y})`}
                className="cursor-pointer"
                opacity={n.enabled ? 1 : 0.45}
                onClick={() => onSelect({ kind: 'node', id: n.id })}
                onKeyDown={(k) => k.key === 'Enter' && onSelect({ kind: 'node', id: n.id })}
              >
                <circle
                  r={R}
                  fill="var(--color-panel-2)"
                  stroke={n.outOfScope ? 'var(--color-danger)' : t.color}
                  strokeDasharray={n.outOfScope ? '4 3' : undefined}
                  strokeWidth={selected === n.id || nodesOnPath.has(n.id) ? 3.5 : 1.5}
                />
                <text textAnchor="middle" dy={4} fontSize={11} fontWeight={700} fill={t.color}>
                  {t.letter}
                </text>
                <text textAnchor="middle" y={R + 13} fontSize={11} fill="var(--color-ink)" stroke="var(--color-well)" strokeWidth={3} paintOrder="stroke">
                  {n.name}
                </text>
                {(n.tier0 || n.owned || n.hasSpn) && (
                  <text textAnchor="middle" y={-R - 5} fontSize={9} fontWeight={700} fill={n.tier0 ? 'var(--color-danger)' : 'var(--color-warn)'}>
                    {n.tier0 ? 'Tier 0' : n.owned ? 'compromis' : 'SPN'}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="absolute bottom-2 right-2 flex gap-1">
        <Button aria-label="Dézoomer" onClick={() => zoom(1 / 1.25)}>−</Button>
        <Button aria-label="Zoomer" onClick={() => zoom(1.25)}>+</Button>
        <Button
          onClick={() => {
            moved.current = false;
            fit();
          }}
        >
          Ajuster
        </Button>
      </div>
    </div>
  );
}
