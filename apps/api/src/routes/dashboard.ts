import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { DOMAINS, reviewGradeBody } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { getDashboard, gradeReview } from '../services/dashboard.ts';

const skillTreeSchema = z.object({
  domains: z.array(
    z.object({
      id: z.enum(DOMAINS),
      requires: z.array(z.enum(DOMAINS)),
      skills: z.array(z.string()),
      rooms: z.array(z.string()),
      planned: z.array(z.string()),
    }),
  ),
});
export type SkillTree = z.infer<typeof skillTreeSchema>;

export function registerDashboardRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/dashboard', async () => getDashboard(ctx));

  app.post('/reviews/:id/grade', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const { grade } = reviewGradeBody.parse(req.body);
    return gradeReview(ctx, id, grade);
  });

  app.get('/skill-tree', async () => {
    const raw = readFileSync(join(ctx.config.contentDir, 'skill-tree.yaml'), 'utf8');
    return skillTreeSchema.parse(parseYaml(raw));
  });
}
