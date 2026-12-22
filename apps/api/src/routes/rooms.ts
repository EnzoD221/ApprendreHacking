import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { heartbeatBody, submitAnswerBody, toolStateBody, upsertNoteBody, TOOLS } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { notFound } from '../errors.ts';
import { listArtifacts, readArtifact } from '../services/artifacts.ts';
import { listEvents } from '../services/events.ts';
import { getNote, listNotes, saveNote } from '../services/notes.ts';
import { getRoomBySlug, getRoomDetail, heartbeat, listRoomSummaries, revealHint, revealSolution, submitAnswer } from '../services/progress.ts';
import { getToolState, setToolState } from '../services/tools-state.ts';

const slugParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) });
const idParams = z.object({ id: z.coerce.number().int().positive() });

export function registerRoomRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/rooms', async () => listRoomSummaries(ctx));

  app.get('/rooms/:slug', async (req) => {
    const { slug } = slugParams.parse(req.params);
    return getRoomDetail(ctx, slug, listArtifacts(ctx.config.contentDir, slug));
  });

  app.get('/rooms/:slug/artifacts/:name', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const { name } = z.object({ name: z.string().min(1).max(200) }).parse(req.params);
    getRoomBySlug(ctx, slug);
    const content = readArtifact(ctx.config.contentDir, slug, name);
    if (content === null) throw notFound('Artefact');
    return { name, content };
  });

  app.get('/rooms/:slug/events', async (req) => {
    const { slug } = slugParams.parse(req.params);
    return listEvents(ctx, { roomId: getRoomBySlug(ctx, slug).id, limit: 50 });
  });

  app.post('/rooms/:slug/heartbeat', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const body = heartbeatBody.parse(req.body);
    heartbeat(ctx, slug, body.taskId, body.seconds);
    return { ok: true };
  });

  const toolParams = slugParams.extend({ tool: z.enum(TOOLS) });
  app.get('/rooms/:slug/tools/:tool', async (req) => {
    const { slug, tool } = toolParams.parse(req.params);
    return { state: getToolState(ctx, getRoomBySlug(ctx, slug).id, tool) };
  });
  app.put('/rooms/:slug/tools/:tool', async (req) => {
    const { slug, tool } = toolParams.parse(req.params);
    const { state } = toolStateBody.parse(req.body);
    setToolState(ctx, getRoomBySlug(ctx, slug).id, tool, state);
    return { ok: true };
  });

  app.get('/rooms/:slug/notes', async (req) => getNote(ctx, slugParams.parse(req.params).slug));
  app.put('/rooms/:slug/notes', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const body = upsertNoteBody.parse(req.body);
    return saveNote(ctx, slug, body.title, body.bodyMd);
  });
  app.get('/notes', async () => listNotes(ctx));
  app.get('/notes/global', async () => getNote(ctx, null));
  app.put('/notes/global', async (req) => {
    const body = upsertNoteBody.parse(req.body);
    return saveNote(ctx, null, body.title, body.bodyMd);
  });

  app.post(
    '/tasks/:id/submit',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req) => {
      const { id } = idParams.parse(req.params);
      const { answer } = submitAnswerBody.parse(req.body);
      return submitAnswer(ctx, id, answer);
    },
  );

  app.post('/tasks/:id/hint', async (req) => revealHint(ctx, idParams.parse(req.params).id));
  app.post('/tasks/:id/solution', async (req) => revealSolution(ctx, idParams.parse(req.params).id));
}
