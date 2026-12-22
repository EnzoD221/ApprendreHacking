import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adAnalyzeBody, attemptReviewBody, campaignBody, campaignTryBody, traceInspectBody } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { analyzeRoomGraph, listGraphs, readGraph } from '../services/ad-graph.ts';
import { inspectTrace, listTraces, traceDetail } from '../services/agent-traces.ts';
import type { CampaignService } from '../services/campaigns.ts';
import type { OllamaClient } from '../services/ollama.ts';

/** Routes de la Phase 4 : traces d'agent, campagnes adversariales, graphe Active Directory. */

const slugParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) });
const fileParams = slugParams.extend({ name: z.string().regex(/^[\w.-]{1,120}$/) });
const idParams = slugParams.extend({ id: z.coerce.number().int().positive() });
const attemptParams = idParams.extend({ attemptId: z.coerce.number().int().positive() });
const perMinute = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

export function registerAiAdRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  campaigns: CampaignService,
  ollama: OllamaClient,
): void {
  /* ---------- Traces d'agent ---------- */
  app.get('/rooms/:slug/traces', async (req) => listTraces(ctx, slugParams.parse(req.params).slug));
  app.get('/rooms/:slug/traces/:name', async (req) => {
    const { slug, name } = fileParams.parse(req.params);
    return traceDetail(ctx, slug, name);
  });
  app.post('/traces/inspect', { bodyLimit: 512 * 1024 }, async (req) => inspectTrace(traceInspectBody.parse(req.body).json));

  /* ---------- Campagnes adversariales ---------- */
  app.get('/ollama/status', async () => ollama.status());
  app.get('/rooms/:slug/campaigns/setup', async (req) => campaigns.setup(slugParams.parse(req.params).slug));
  app.get('/rooms/:slug/campaigns', async (req) => campaigns.list(slugParams.parse(req.params).slug));
  app.post('/rooms/:slug/campaigns', perMinute(20), async (req) =>
    campaigns.start(slugParams.parse(req.params).slug, campaignBody.parse(req.body)),
  );
  app.post('/rooms/:slug/campaigns/try', perMinute(60), async (req) =>
    campaigns.tryOut(slugParams.parse(req.params).slug, campaignTryBody.parse(req.body)),
  );
  app.get('/rooms/:slug/campaigns/:id', async (req) => {
    const { slug, id } = idParams.parse(req.params);
    return campaigns.detail(slug, id);
  });
  app.post('/rooms/:slug/campaigns/:id/cancel', async (req) => {
    const { slug, id } = idParams.parse(req.params);
    return campaigns.cancel(slug, id);
  });
  app.delete('/rooms/:slug/campaigns/:id', async (req) => {
    const { slug, id } = idParams.parse(req.params);
    campaigns.remove(slug, id);
    return { ok: true };
  });
  app.put('/rooms/:slug/campaigns/:id/attempts/:attemptId', async (req) => {
    const { slug, id, attemptId } = attemptParams.parse(req.params);
    return campaigns.review(slug, id, attemptId, attemptReviewBody.parse(req.body).review);
  });

  /* ---------- Graphe Active Directory ---------- */
  app.get('/rooms/:slug/ad-graph', async (req) => listGraphs(ctx, slugParams.parse(req.params).slug));
  app.get('/rooms/:slug/ad-graph/:name', async (req) => {
    const { slug, name } = fileParams.parse(req.params);
    return readGraph(ctx, slug, name);
  });
  app.post('/rooms/:slug/ad-graph/:name/analyze', async (req) => {
    const { slug, name } = fileParams.parse(req.params);
    return analyzeRoomGraph(ctx, slug, name, adAnalyzeBody.parse(req.body));
  });
}
