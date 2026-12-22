import { basename } from 'node:path';
import type {
  PcapCaptureView,
  PcapPacketDetail,
  PcapPacketsResult,
  PcapStatsView,
  PcapStreamView,
} from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { badRequest, notFound } from '../errors.ts';
import { evalFilter, FilterError, parseFilter } from '../emulators/pcap-filter.ts';
import {
  followTcpStream,
  parseCapture,
  PcapError,
  summarize,
  type ParsedCapture,
} from '../emulators/pcap.ts';
import { loadCached, resolveDataset, roomDatasets } from './datasets.ts';

function load(ctx: AppContext, slug: string, name: string): ParsedCapture {
  const { path } = resolveDataset(ctx, slug, 'pcap', name);
  try {
    return loadCached('pcap', path, (buf) =>
      parseCapture(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)),
    );
  } catch (err) {
    if (err instanceof PcapError) throw badRequest(`Capture illisible : ${err.message}`);
    throw err;
  }
}

export function listCaptures(ctx: AppContext, slug: string): PcapCaptureView[] {
  return roomDatasets(ctx, slug).datasets.pcap.map((rel) => {
    const name = basename(rel);
    const cap = load(ctx, slug, name);
    const first = cap.packets[0];
    const last = cap.packets.at(-1);
    return {
      name,
      packets: cap.packets.length,
      bytes: cap.packets.reduce((a, p) => a + p.length, 0),
      firstAt: first ? new Date(first.tsMs).toISOString() : null,
      lastAt: last ? new Date(last.tsMs).toISOString() : null,
      linkType: cap.linkType,
    };
  });
}

export function filterPackets(
  ctx: AppContext,
  slug: string,
  name: string,
  filter: string,
  offset: number,
  limit: number,
): PcapPacketsResult {
  const cap = load(ctx, slug, name);
  let node;
  try {
    node = parseFilter(filter);
  } catch (err) {
    if (err instanceof FilterError) throw badRequest(`Filtre invalide : ${err.message}`);
    throw err;
  }
  const first = cap.packets[0]?.tsMs ?? 0;
  const matched = cap.packets.filter((p) => evalFilter(node, p));
  return {
    total: cap.packets.length,
    matched: matched.length,
    packets: matched.slice(offset, offset + limit).map((p) => summarize(p, first)),
  };
}

export function packetDetail(
  ctx: AppContext,
  slug: string,
  name: string,
  no: number,
): PcapPacketDetail {
  const cap = load(ctx, slug, name);
  const p = cap.packets[no - 1];
  if (!p) throw notFound(`Paquet n°${no}`);
  return {
    summary: summarize(p, cap.packets[0]?.tsMs ?? 0),
    timestamp: new Date(p.tsMs).toISOString(),
    layers: p.layers,
    bytesBase64: Buffer.from(p.data).toString('base64'),
  };
}

export function tcpStream(
  ctx: AppContext,
  slug: string,
  name: string,
  index: number,
): PcapStreamView {
  const cap = load(ctx, slug, name);
  const s = followTcpStream(cap.packets, index);
  if (!s) throw notFound(`Flux TCP n°${index}`);
  // Limite l'affichage à 256 Kio par flux.
  let budget = 256 * 1024;
  const segments = s.segments.map((seg) => {
    const text = seg.text.slice(0, Math.max(0, budget));
    budget -= text.length;
    return { ...seg, text };
  });
  return { index, client: s.client, server: s.server, segments };
}

export function captureStats(ctx: AppContext, slug: string, name: string): PcapStatsView {
  const cap = load(ctx, slug, name);
  const conv = new Map<string, PcapStatsView['conversations'][number]>();
  const protos = new Map<string, number>();
  const dns = new Map<string, PcapStatsView['dnsQueries'][number]>();
  const http: PcapStatsView['httpRequests'] = [];
  for (const p of cap.packets) {
    protos.set(p.protocol, (protos.get(p.protocol) ?? 0) + 1);
    if (p.fields.has('ip.src')) {
      const transport = p.protocols.has('tcp')
        ? 'TCP'
        : p.protocols.has('udp')
          ? 'UDP'
          : p.protocols.has('icmp')
            ? 'ICMP'
            : 'IP';
      const [a, b] = [p.src, p.dst].sort();
      const key = `${a}|${b}|${transport}`;
      const c = conv.get(key) ?? { a: a!, b: b!, protocol: transport, packets: 0, bytes: 0 };
      c.packets++;
      c.bytes += p.length;
      conv.set(key, c);
    }
    if (p.fields.get('dns.flags.response')?.[0] === 0) {
      const names = p.fields.get('dns.qry.name') ?? [];
      const types = p.fields.get('dns.qry.type') ?? [];
      names.forEach((n, i) => {
        const type = String(types[i] ?? '?');
        const key = `${n}|${type}`;
        const d = dns.get(key) ?? { name: String(n), type, count: 0 };
        d.count++;
        dns.set(key, d);
      });
    }
    if (p.fields.has('http.request.method')) {
      http.push({
        no: p.no,
        method: String(p.fields.get('http.request.method')?.[0] ?? ''),
        host: String(p.fields.get('http.host')?.[0] ?? ''),
        uri: String(p.fields.get('http.request.uri')?.[0] ?? ''),
      });
    }
  }
  return {
    conversations: [...conv.values()].sort((x, y) => y.bytes - x.bytes),
    protocols: [...protos.entries()]
      .map(([n, c]) => ({ name: n, packets: c }))
      .sort((x, y) => y.packets - x.packets),
    dnsQueries: [...dns.values()].sort((x, y) => y.count - x.count || x.name.localeCompare(y.name)),
    httpRequests: http.slice(0, 500),
  };
}
