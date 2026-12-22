import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { labStartBody } from '@mjh/shared';
import type { LabService } from '../services/labs.ts';

/** Routes de la Phase 5 : labs Docker pilotés depuis le cockpit. */

const slugParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) });
const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

export function registerLabRoutes(app: FastifyInstance, labs: LabService): void {
  app.get('/labs', async () => labs.list());
  app.post('/labs/stop-all', limited, async () => labs.stopAll());
  app.get('/rooms/:slug/lab', async (req) => labs.get(slugParams.parse(req.params).slug));
  app.post('/rooms/:slug/lab/start', limited, async (req) =>
    labs.start(slugParams.parse(req.params).slug, labStartBody.parse(req.body ?? {}).scenarios),
  );
  app.post('/rooms/:slug/lab/reset', limited, async (req) =>
    labs.reset(slugParams.parse(req.params).slug, labStartBody.parse(req.body ?? {}).scenarios),
  );
  app.post('/rooms/:slug/lab/stop', limited, async (req) => labs.stop(slugParams.parse(req.params).slug));
}
