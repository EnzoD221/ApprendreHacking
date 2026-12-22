import type { AdAnalysisView, AdAnalyzeInput, AdEdge, AdGraph, AdPathView } from '@mjh/shared';

/** Moteur d'analyse du graphe Active Directory (Phase 4) : parcours en largeur, fonctions pures. */

const MAX_PATHS = 10;

function usable(graph: AdGraph, removed: ReadonlySet<string>, avoidOutOfScope: boolean): AdEdge[] {
  const blocked = new Set(
    graph.nodes.filter((n) => !n.enabled || (avoidOutOfScope && n.outOfScope)).map((n) => n.id),
  );
  return graph.edges.filter((e) => !removed.has(e.id) && !blocked.has(e.from) && !blocked.has(e.to));
}

const groupBy = (edges: AdEdge[], key: 'from' | 'to'): Map<string, AdEdge[]> => {
  const map = new Map<string, AdEdge[]>();
  for (const e of edges) {
    const list = map.get(e[key]);
    if (list) list.push(e);
    else map.set(e[key], [e]);
  }
  return map;
};

/** Distance de chaque nœud à la cible la plus proche (parcours à rebours). */
function distancesTo(edges: AdEdge[], targets: readonly string[]): Map<string, number> {
  const incoming = groupBy(edges, 'to');
  const dist = new Map(targets.map((t) => [t, 0]));
  const queue = [...dist.keys()];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i]!;
    for (const e of incoming.get(node) ?? []) {
      if (dist.has(e.from)) continue;
      dist.set(e.from, dist.get(node)! + 1);
      queue.push(e.from);
    }
  }
  return dist;
}

function shortestPaths(graph: AdGraph, edges: AdEdge[], from: string[], to: string[]): AdPathView[] {
  const dist = distancesTo(edges, to);
  const reachable = from.filter((f) => dist.has(f) && dist.get(f)! > 0);
  if (reachable.length === 0) return [];
  const best = Math.min(...reachable.map((f) => dist.get(f)!));
  const outgoing = groupBy(edges, 'from');
  const outOfScope = new Set(graph.nodes.filter((n) => n.outOfScope).map((n) => n.id));
  const paths: AdPathView[] = [];
  const walk = (node: string, nodes: string[], used: string[]) => {
    if (paths.length >= MAX_PATHS) return;
    const d = dist.get(node)!;
    if (d === 0) {
      paths.push({ nodes, edges: used, outOfScope: nodes.some((n) => outOfScope.has(n)) });
      return;
    }
    for (const e of outgoing.get(node) ?? []) {
      if (dist.get(e.to) === d - 1) walk(e.to, [...nodes, e.to], [...used, e.id]);
    }
  };
  for (const f of reachable) if (dist.get(f) === best) walk(f, [f], []);
  return paths;
}

const defaults = (graph: AdGraph, input: AdAnalyzeInput) => ({
  from: input.from.length ? input.from : graph.nodes.filter((n) => n.owned).map((n) => n.id),
  to: input.to.length ? input.to : graph.nodes.filter((n) => n.tier0).map((n) => n.id),
});

export function analyzeGraph(graph: AdGraph, input: AdAnalyzeInput): AdAnalysisView {
  const { from, to } = defaults(graph, input);
  const edges = usable(graph, new Set(input.removedEdges), input.avoidOutOfScope);
  const paths = shortestPaths(graph, edges, from, to);
  const connected = (subset: AdEdge[]) => {
    const dist = distancesTo(subset, to);
    return from.some((f) => (dist.get(f) ?? 0) > 0);
  };
  // Une relation commune à tous les chemins est forcément sur le premier plus court chemin.
  const chokePoints = (paths[0]?.edges ?? []).filter((id) => !connected(edges.filter((e) => e.id !== id)));
  const dist = distancesTo(edges, to);
  const users = graph.nodes.filter((n) => n.type === 'User' && n.enabled && !n.tier0);
  return {
    paths,
    chokePoints,
    exposedUsers: users.filter((u) => dist.has(u.id)).map((u) => u.id),
    totalUsers: users.length,
  };
}
