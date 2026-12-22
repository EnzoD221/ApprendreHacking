import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  intruderBody,
  intruderReplayBody,
  pcapQueryBody,
  proxySendBody,
  sastAdhocBody,
  sastTriageBody,
  siemSearchBody,
} from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { PCAP_FIELDS, PCAP_PROTOCOLS } from '../emulators/pcap-filter.ts';
import {
  captureStats,
  filterPackets,
  listCaptures,
  packetDetail,
  tcpStream,
} from '../services/pcap.ts';
import type { ProxyService } from '../services/proxy.ts';
import { readRoomCode, scanAdhoc, scanRoom, setTriage } from '../services/sast.ts';
import { listSiemSources, searchSiem } from '../services/siem.ts';

/** Routes des émulateurs d'outils professionnels (Phase 3) : proxy, SIEM, PCAP, SAST. */

const slugParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) });
const fileParams = slugParams.extend({ name: z.string().regex(/^[\w.-]{1,120}$/) });

export function registerProToolRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  proxy: ProxyService,
): void {
  /* ---------- Proxy HTTP ---------- */
  app.get('/rooms/:slug/proxy/targets', async (req) =>
    proxy.targetsFor(slugParams.parse(req.params).slug),
  );

  app.post(
    '/rooms/:slug/proxy/send',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    async (req) => {
      const { slug } = slugParams.parse(req.params);
      const body = proxySendBody.parse(req.body);
      return proxy.send(slug, body.raw, body.source);
    },
  );

  app.get('/rooms/:slug/proxy/history', async (req) =>
    proxy.history(slugParams.parse(req.params).slug),
  );
  app.get('/rooms/:slug/proxy/history/:id', async (req) => {
    const { slug, id } = slugParams
      .extend({ id: z.coerce.number().int().positive() })
      .parse(req.params);
    return proxy.exchange(slug, id);
  });
  app.delete('/rooms/:slug/proxy/history', async (req) => ({
    deleted: proxy.clearHistory(slugParams.parse(req.params).slug),
  }));

  app.post(
    '/rooms/:slug/proxy/intruder',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req) => {
      const { slug } = slugParams.parse(req.params);
      const body = intruderBody.parse(req.body);
      return proxy.intruder(slug, body.template, body.mode, body.payloads, body.grep);
    },
  );
  app.post('/rooms/:slug/proxy/intruder/replay', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const body = intruderReplayBody.parse(req.body);
    return proxy.intruderReplay(slug, body.template, body.mode, body.payload, body.position);
  });

  /* ---------- SIEM ---------- */
  app.get('/rooms/:slug/siem/sources', async (req) =>
    listSiemSources(ctx, slugParams.parse(req.params).slug),
  );
  app.post('/rooms/:slug/siem/search', async (req) => {
    const { slug } = slugParams.parse(req.params);
    return searchSiem(ctx, slug, siemSearchBody.parse(req.body));
  });

  /* ---------- Analyseur PCAP ---------- */
  app.get('/pcap/fields', async () => ({ protocols: PCAP_PROTOCOLS, fields: PCAP_FIELDS }));
  app.get('/rooms/:slug/pcap', async (req) => listCaptures(ctx, slugParams.parse(req.params).slug));
  app.post('/rooms/:slug/pcap/:name/packets', async (req) => {
    const { slug, name } = fileParams.parse(req.params);
    const body = pcapQueryBody.parse(req.body);
    return filterPackets(ctx, slug, name, body.filter, body.offset, body.limit);
  });
  app.get('/rooms/:slug/pcap/:name/packets/:no', async (req) => {
    const { slug, name, no } = fileParams
      .extend({ no: z.coerce.number().int().positive() })
      .parse(req.params);
    return packetDetail(ctx, slug, name, no);
  });
  app.get('/rooms/:slug/pcap/:name/streams/:index', async (req) => {
    const { slug, name, index } = fileParams
      .extend({ index: z.coerce.number().int().min(0) })
      .parse(req.params);
    return tcpStream(ctx, slug, name, index);
  });
  app.get('/rooms/:slug/pcap/:name/stats', async (req) => {
    const { slug, name } = fileParams.parse(req.params);
    return captureStats(ctx, slug, name);
  });

  /* ---------- Revue SAST ---------- */
  app.get('/rooms/:slug/sast', async (req) => scanRoom(ctx, slugParams.parse(req.params).slug));
  app.get('/rooms/:slug/sast/files/:name', async (req) => {
    const { slug, name } = fileParams.parse(req.params);
    return readRoomCode(ctx, slug, name);
  });
  app.put('/rooms/:slug/sast/triage', async (req) => {
    const { slug } = slugParams.parse(req.params);
    const body = sastTriageBody.parse(req.body);
    return setTriage(ctx, slug, body.findingId, body.status, body.note);
  });
  app.post('/sast/scan', { bodyLimit: 128 * 1024 }, async (req) => {
    const body = sastAdhocBody.parse(req.body);
    return scanAdhoc(body.filename, body.code);
  });
}
