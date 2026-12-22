import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { loadCheatsheets } from '@mjh/content-sync';
import type { CheatsheetSpec, CheatsheetView } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { notFound } from '../errors.ts';
import { commandStats } from '../services/command-log.ts';

function toView(sheet: CheatsheetSpec, usage: Map<string, number>): CheatsheetView {
  const used = [sheet.tool, ...sheet.aliases].reduce((sum, p) => sum + (usage.get(p) ?? 0), 0);
  return {
    id: sheet.id,
    title: sheet.title,
    tool: sheet.tool,
    aliases: sheet.aliases,
    category: sheet.category,
    summary: sheet.summary,
    caution: sheet.caution ?? null,
    docs: sheet.docs ?? null,
    entries: sheet.entries,
    usedCount: used,
  };
}

export function registerCheatsheetRoutes(app: FastifyInstance, ctx: AppContext): void {
  // Relu à chaque requête : quelques petits fichiers YAML, et l'édition du contenu est visible sans redémarrer.
  const usage = () => new Map(commandStats(ctx).map((s) => [s.program, s.count]));

  app.get('/cheatsheets', async () => {
    const u = usage();
    return loadCheatsheets(ctx.config.contentDir).map((s) => toView(s, u));
  });

  app.get('/cheatsheets/:id', async (req) => {
    const { id } = z.object({ id: z.string().regex(/^[a-z0-9-]{1,80}$/) }).parse(req.params);
    const sheet = loadCheatsheets(ctx.config.contentDir).find((s) => s.id === id);
    if (!sheet) throw notFound(`Cheat-sheet « ${id} »`);
    return toView(sheet, usage());
  });
}
