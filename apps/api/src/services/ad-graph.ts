import { basename } from 'node:path';
import { adGraphSchema, type AdAnalysisView, type AdAnalyzeInput, type AdGraph } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { analyzeGraph } from '../emulators/ad-graph.ts';
import { badRequest } from '../errors.ts';
import { loadCached, resolveDataset, roomDatasets } from './datasets.ts';

export const listGraphs = (ctx: AppContext, slug: string): string[] =>
  roomDatasets(ctx, slug).datasets.graph.map((p) => basename(p));

export function readGraph(ctx: AppContext, slug: string, name: string): AdGraph {
  const { path } = resolveDataset(ctx, slug, 'graph', name);
  return loadCached('graph', path, (buf) => adGraphSchema.parse(JSON.parse(buf.toString('utf8'))));
}

export function analyzeRoomGraph(ctx: AppContext, slug: string, name: string, input: AdAnalyzeInput): AdAnalysisView {
  const graph = readGraph(ctx, slug, name);
  const known = new Set(graph.nodes.map((n) => n.id));
  const unknown = [...input.from, ...input.to].find((n) => !known.has(n));
  if (unknown) throw badRequest(`Nœud inconnu : ${unknown}`);
  return analyzeGraph(graph, input);
}

/**
 * Validateur « ad/coupure-unique » : retirée seule, la relation doit supprimer tout chemin du compte
 * compromis au Tier 0 (y compris par un actif hors périmètre) ET laisser le moins de comptes exposés
 * parmi les points de passage obligés.
 */
export function validateSingleCut(ctx: AppContext, slug: string, answer: string): boolean {
  const [name] = listGraphs(ctx, slug);
  if (!name) return false;
  const graph = readGraph(ctx, slug, name);
  const run = (removedEdges: string[]) =>
    analyzeGraph(graph, { from: [], to: [], removedEdges, avoidOutOfScope: false });
  const exposed = new Map(run([]).chokePoints.map((id) => [id, run([id]).exposedUsers.length]));
  const mine = exposed.get(answer.trim().toLowerCase());
  return mine !== undefined && mine === Math.min(...exposed.values());
}
