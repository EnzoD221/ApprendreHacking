import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  findingBody,
  findingFromProxyBody,
  findingFromSastBody,
  findingsOrderBody,
  reportBody,
} from '@mjh/shared';
import type { AppContext } from '../context.ts';
import type { ProxyService } from '../services/proxy.ts';
import {
  addFinding,
  createReport,
  deleteFinding,
  deleteReport,
  DRAFT_VECTOR,
  getReport,
  listReports,
  reorderFindings,
  reportToMarkdown,
  roomReport,
  updateFinding,
  updateReport,
} from '../services/reports.ts';
import { getRoomFinding } from '../services/sast.ts';

const idParams = z.object({ id: z.coerce.number().int().positive() });
const findingParams = idParams.extend({ findingId: z.coerce.number().int().positive() });
const slugParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) });

/** Bloc de code Markdown sûr (clôture plus longue que toute suite de ` du contenu). */
function fence(content: string, lang = 'http'): string {
  const longest = Math.max(2, ...[...content.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}${lang}\n${content.trimEnd()}\n${f}`;
}

export function registerReportRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  proxy: ProxyService,
): void {
  app.get('/reports', async () => listReports(ctx));
  app.post('/reports', async (req) => createReport(ctx, reportBody.parse(req.body)));
  app.get('/reports/:id', async (req) => getReport(ctx, idParams.parse(req.params).id));
  app.put('/reports/:id', async (req) =>
    updateReport(ctx, idParams.parse(req.params).id, reportBody.parse(req.body)),
  );
  app.delete('/reports/:id', async (req) => {
    deleteReport(ctx, idParams.parse(req.params).id);
    return { ok: true };
  });
  app.get('/reports/:id/export.md', async (req, reply) => {
    const report = getReport(ctx, idParams.parse(req.params).id);
    const name =
      report.title
        .normalize('NFD')
        .replace(/[^\w-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .toLowerCase() || 'rapport';
    return reply
      .header('content-type', 'text/markdown; charset=utf-8')
      .header('content-disposition', `attachment; filename="${name}.md"`)
      .send(reportToMarkdown(report));
  });

  app.post('/reports/:id/findings', async (req) =>
    addFinding(ctx, idParams.parse(req.params).id, findingBody.parse(req.body)),
  );
  app.put('/reports/:id/findings/:findingId', async (req) => {
    const { id, findingId } = findingParams.parse(req.params);
    return updateFinding(ctx, id, findingId, findingBody.parse(req.body));
  });
  app.delete('/reports/:id/findings/:findingId', async (req) => {
    const { id, findingId } = findingParams.parse(req.params);
    deleteFinding(ctx, id, findingId);
    return { ok: true };
  });
  app.put('/reports/:id/findings-order', async (req) =>
    reorderFindings(ctx, idParams.parse(req.params).id, findingsOrderBody.parse(req.body).ids),
  );

  /* Rapport de la room + import depuis les autres outils */
  app.get('/rooms/:slug/report', async (req) => roomReport(ctx, slugParams.parse(req.params).slug));

  app.post('/rooms/:slug/report/from-proxy', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const { historyId } = findingFromProxyBody.parse(req.body);
    const ex = proxy.exchange(slug, historyId);
    const report = roomReport(ctx, slug);
    const responseHead = [
      `HTTP/1.1 ${ex.response.status} ${ex.response.statusText}`,
      ...ex.response.headers.map(([k, v]) => `${k}: ${v}`),
    ].join('\n');
    const body =
      ex.response.body.length > 3000
        ? `${ex.response.body.slice(0, 3000)}\n[… tronqué]`
        : ex.response.body;
    return addFinding(ctx, report.id, {
      title: `À qualifier : ${ex.method} ${ex.target}`.slice(0, 200),
      cvssVector: DRAFT_VECTOR,
      cwe: '',
      asset: `${ex.host}${ex.target.split('?')[0]}`.slice(0, 300),
      descriptionMd: '',
      stepsMd: `Requête envoyée (proxy, ${ex.createdAt}) :\n\n${fence(ex.request)}\n\nRéponse obtenue :\n\n${fence(`${responseHead}\n\n${body}`)}`,
      impactMd: '',
      remediationMd: '',
      referencesMd: '',
      status: 'open',
    });
  });

  app.post('/rooms/:slug/report/from-sast', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const { findingId } = findingFromSastBody.parse(req.body);
    const f = getRoomFinding(ctx, slug, findingId);
    const report = roomReport(ctx, slug);
    return addFinding(ctx, report.id, {
      title: f.title,
      cvssVector: DRAFT_VECTOR,
      cwe: f.cwe,
      asset: `${f.file}:${f.line}`,
      descriptionMd: f.message,
      stepsMd: `Code concerné (${f.file}, ligne ${f.line}) :\n\n${fence(f.snippet, '')}`,
      impactMd: '',
      remediationMd: f.remediation,
      referencesMd: `- ${f.cwe} : https://cwe.mitre.org/data/definitions/${f.cwe.replace('CWE-', '')}.html\n- OWASP Top 10 ${f.owasp}`,
      status: 'open',
    });
  });
}
