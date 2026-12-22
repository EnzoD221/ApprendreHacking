import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import { LOCAL_PROFILE_ID, type Db } from '@mjh/db';
import type { AppConfig } from './config.ts';
import type { AppContext } from './context.ts';
import { HttpError } from './errors.ts';
import { registerAiAdRoutes } from './routes/ai-ad-tools.ts';
import { registerDashboardRoutes } from './routes/dashboard.ts';
import { registerLabRoutes } from './routes/labs.ts';
import { registerProToolRoutes } from './routes/pro-tools.ts';
import { registerReportRoutes } from './routes/reports.ts';
import { registerCheatsheetRoutes } from './routes/cheatsheets.ts';
import { registerRoomRoutes } from './routes/rooms.ts';
import { registerTerminalRoutes } from './routes/terminal.ts';
import { validateSingleCut } from './services/ad-graph.ts';
import { CampaignService } from './services/campaigns.ts';
import { createDockerClient, type DockerApi } from './services/docker.ts';
import { LabService } from './services/labs.ts';
import { OllamaClient } from './services/ollama.ts';
import { ProxyService } from './services/proxy.ts';
import { reportValidators } from './services/report-validators.ts';
import { TerminalService } from './services/terminal.ts';
import { collectValidators, createSimulators } from './sims/registry.ts';
import { systemClock, type Clock } from './time.ts';

export interface BuildAppOptions {
  db: Db;
  config: AppConfig;
  clock?: Clock;
  logger?: boolean;
  /** Client Docker (remplacé par un faux moteur dans les tests). */
  docker?: DockerApi;
}

/** En-tête exigé sur toute requête qui modifie l'état (protection CSRF : force un preflight CORS refusé). */
export const CLIENT_HEADER = 'x-mjh-client';

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ? { level: opts.config.logLevel } : false,
    bodyLimit: 64 * 1024,
  });

  const sims = createSimulators(opts.config.contentDir);
  const ctx: AppContext = {
    db: opts.db,
    config: opts.config,
    clock: opts.clock ?? systemClock,
    profileId: LOCAL_PROFILE_ID,
    validators: collectValidators(sims),
  };
  for (const [name, fn] of Object.entries(reportValidators(ctx))) ctx.validators.set(name, fn);

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  // Anti DNS-rebinding : seuls les noms d'hôte locaux attendus sont acceptés.
  const allowedHosts = new Set([`127.0.0.1:${opts.config.port}`, `localhost:${opts.config.port}`]);
  if (opts.config.inContainer) allowedHosts.add(`api:${opts.config.port}`);
  app.addHook('onRequest', async (req, reply) => {
    const host = (req.headers.host ?? '').toLowerCase();
    if (!allowedHosts.has(host)) {
      return reply.code(421).send({ error: { code: 'bad_host', message: `Hôte non autorisé : ${host}` } });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers[CLIENT_HEADER] !== 'cockpit') {
      return reply
        .code(403)
        .send({ error: { code: 'missing_client_header', message: `En-tête ${CLIENT_HEADER} requis` } });
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: { code: 'validation', message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
      });
    }
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.code(status).send({ error: { code: 'request', message: (err as Error).message } });
    }
    req.log.error(err);
    return reply.code(500).send({ error: { code: 'internal', message: 'Erreur interne (voir les logs de l’API).' } });
  });

  app.get('/health', async () => ({ ok: true }));
  registerRoomRoutes(app, ctx);
  registerDashboardRoutes(app, ctx);
  registerCheatsheetRoutes(app, ctx);
  const docker = opts.docker ?? createDockerClient(opts.config.docker);
  const terminal = new TerminalService(ctx, docker);
  registerTerminalRoutes(app, ctx, terminal);
  const labs = new LabService(ctx, docker, terminal);
  terminal.labObserver = (slug, cmd) => labs.observe(slug, cmd);
  registerLabRoutes(app, labs);
  for (const sim of sims) sim.register(app, ctx);
  const proxy = new ProxyService(ctx, sims.flatMap((s) => s.httpTargets ?? []));
  registerProToolRoutes(app, ctx, proxy);
  registerReportRoutes(app, ctx, proxy);

  const ollama = new OllamaClient(opts.config.ollamaUrl);
  const campaigns = new CampaignService(ctx, ollama);
  app.addHook('onClose', async () => campaigns.close());
  registerAiAdRoutes(app, ctx, campaigns, ollama);
  ctx.validators.set('campagne/asr-residuel', (answer) =>
    campaigns.validateResidual('ai-campagne-novabot', answer),
  );
  ctx.validators.set('ad/coupure-unique', (answer) => validateSingleCut(ctx, 'ad-chemin-tier0', answer));

  return app;
}
