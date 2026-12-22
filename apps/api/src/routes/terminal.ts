import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { terminalSessionBody, type TerminalSessionTicket } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { HttpError } from '../errors.ts';
import { clearCommands, commandStats, listCommands } from '../services/command-log.ts';
import { getRoomBySlug } from '../services/progress.ts';
import type { TerminalService } from '../services/terminal.ts';

const historyQuery = z.object({
  room: z
    .string()
    .regex(/^[a-z0-9-]{1,80}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export function registerTerminalRoutes(app: FastifyInstance, ctx: AppContext, terminal: TerminalService): void {
  app.get('/terminal/status', async () => terminal.status());

  app.post('/terminal/attackbox/start', async () => terminal.startAttackbox());

  app.post(
    '/terminal/sessions',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req): Promise<TerminalSessionTicket> => {
      const body = terminalSessionBody.parse(req.body ?? {});
      const ticket = await terminal.createTicket(body.roomSlug, body.cols, body.rows);
      return { ticket, wsPath: '/terminal/ws', expiresInS: 30 };
    },
  );

  /**
   * WebSocket du terminal. Un WebSocket n'est pas soumis à CORS : on vérifie donc l'Origin
   * (seul le cockpit local est accepté) en plus du ticket à usage unique obtenu par POST.
   */
  const allowedOrigins = new Set(ctx.config.webOrigins);
  app.get(
    '/terminal/ws',
    {
      websocket: true,
      preValidation: async (req) => {
        const origin = req.headers.origin;
        if (!origin || !allowedOrigins.has(origin)) {
          throw new HttpError(403, 'bad_origin', `Origine refusée pour le terminal : ${origin ?? '(aucune)'}`);
        }
      },
    },
    (socket, req) => {
      const { ticket } = z.object({ ticket: z.string().min(10).max(100) }).catch({ ticket: '' }).parse(req.query);
      void terminal.attach(socket, ticket);
    },
  );

  app.get('/terminal/history', async (req) => {
    const q = historyQuery.parse(req.query);
    const roomId = q.room ? getRoomBySlug(ctx, q.room).id : null;
    return listCommands(ctx, { roomId, limit: q.limit });
  });

  app.delete('/terminal/history', async () => ({ deleted: clearCommands(ctx) }));

  app.get('/terminal/stats', async () => commandStats(ctx));
}
