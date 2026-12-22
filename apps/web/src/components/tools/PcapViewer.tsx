'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  PcapCaptureView,
  PcapPacketDetail,
  PcapPacketsResult,
  PcapStatsView,
  PcapStreamView,
} from '@mjh/shared';
import { Button, ErrorBox } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

const PROTO_COLORS: Record<string, string> = {
  DNS: 'text-ink-2',
  HTTP: 'text-ink',
  TLS: 'text-ink-2',
  TCP: 'text-ink-2',
  UDP: 'text-ink-2',
  ARP: 'text-ink-3',
  ICMP: 'text-ink-2',
};

function HexDump({ base64 }: { base64: string }) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const lines: string[] = [];
  for (let off = 0; off < bytes.length; off += 16) {
    const chunk = Array.from(bytes.slice(off, off + 16));
    const hex = chunk.map((b) => b.toString(16).padStart(2, '0')).join(' ');
    const ascii = chunk.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${off.toString(16).padStart(4, '0')}  ${hex.padEnd(47)}  ${ascii}`);
  }
  return (
    <pre
      aria-label="Octets (hexadécimal)"
      className="overflow-auto whitespace-pre p-2 font-mono text-xs leading-4 text-ink-2"
    >
      {lines.join('\n')}
    </pre>
  );
}

/** Analyseur de captures réseau (façon Wireshark) : filtres d'affichage, détail des couches, flux TCP, statistiques. */
export function PcapViewer({ slug }: { slug: string }) {
  const [captures, setCaptures] = useState<PcapCaptureView[] | null>(null);
  const [capture, setCapture] = useState<string>('');
  const [filter, setFilter] = useState('');
  const [fields, setFields] = useState<string[]>([]);
  const [packets, setPackets] = useState<PcapPacketsResult | null>(null);
  const [detail, setDetail] = useState<PcapPacketDetail | null>(null);
  const [stream, setStream] = useState<PcapStreamView | null>(null);
  const [stats, setStats] = useState<PcapStatsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<PcapCaptureView[]>(`/rooms/${slug}/pcap`)
      .then((c) => {
        setCaptures(c);
        if (c[0]) setCapture(c[0].name);
      })
      .catch((e: unknown) => setError(errMsg(e)));
    api
      .get<{ protocols: string[]; fields: string[] }>('/pcap/fields')
      .then((r) => setFields([...r.protocols, ...r.fields]))
      .catch(() => undefined);
  }, [slug]);

  const base = `/rooms/${slug}/pcap/${encodeURIComponent(capture)}`;

  const apply = useCallback(
    async (f: string) => {
      if (!capture) return;
      setError(null);
      try {
        setPackets(
          await api.post<PcapPacketsResult>(`${base}/packets`, { filter: f, limit: 1000 }),
        );
      } catch (e) {
        setError(errMsg(e));
      }
    },
    [base, capture],
  );

  useEffect(() => {
    setDetail(null);
    setStream(null);
    setStats(null);
    void apply('');
  }, [apply]);

  const select = async (no: number) => {
    try {
      setDetail(await api.get<PcapPacketDetail>(`${base}/packets/${no}`));
    } catch (e) {
      setError(errMsg(e));
    }
  };
  const follow = async (index: number) => {
    try {
      setStream(await api.get<PcapStreamView>(`${base}/streams/${index}`));
      setStats(null);
    } catch (e) {
      setError(errMsg(e));
    }
  };
  const loadStats = async () => {
    try {
      setStats(await api.get<PcapStatsView>(`${base}/stats`));
      setStream(null);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  if (captures && captures.length === 0)
    return <p className="p-4 text-sm text-ink-3">Aucune capture réseau dans cette room.</p>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="flex shrink-0 flex-wrap gap-2 border-b border-line p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void apply(filter);
        }}
      >
        <select
          aria-label="Capture"
          value={capture}
          onChange={(e) => setCapture(e.target.value)}
          className="rounded-md border border-line bg-panel px-1 text-xs"
        >
          {captures?.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name} ({c.packets} paquets)
            </option>
          ))}
        </select>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filtre d'affichage"
          placeholder="ex. dns.qry.type == TXT && ip.src == 10.20.4.15"
          spellCheck={false}
          list="mjh-pcap-fields"
          className={`min-w-0 flex-1 basis-60 rounded-md border bg-panel px-2 py-1 font-mono text-sm ${error ? 'border-danger' : 'border-line'}`}
        />
        <datalist id="mjh-pcap-fields">
          {fields.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <Button type="submit" variant="primary">
          Appliquer
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setFilter('');
            void apply('');
          }}
        >
          Effacer
        </Button>
        <Button onClick={() => void loadStats()}>Statistiques</Button>
      </form>
      {error && (
        <div className="p-2">
          <ErrorBox message={error} />
        </div>
      )}
      <div className="min-h-24 flex-[3] overflow-auto border-b border-line">
        {packets && (
          <p className="sticky top-0 left-0 z-10 h-6 bg-panel px-2 text-xs leading-6 text-ink-3">
            {packets.matched} / {packets.total} paquets affichés
          </p>
        )}
        <table className="w-full text-xs" aria-label="Paquets">
          <thead className="sticky top-6 bg-panel text-left text-ink-3">
            <tr>
              <th className="px-2">N°</th>
              <th className="px-2">Temps</th>
              <th className="px-2">Source</th>
              <th className="px-2">Destination</th>
              <th className="px-2">Proto</th>
              <th className="px-2">Long.</th>
              <th className="px-2">Info</th>
            </tr>
          </thead>
          <tbody>
            {packets?.packets.map((p) => (
              <tr
                key={p.no}
                onClick={() => void select(p.no)}
                className={`cursor-pointer font-mono hover:bg-panel-2 ${detail?.summary.no === p.no ? 'bg-panel-2' : ''}`}
              >
                <td className="px-2 text-ink-3">{p.no}</td>
                <td className="px-2">{p.time.toFixed(3)}</td>
                <td className="px-2">{p.src}</td>
                <td className="px-2">{p.dst}</td>
                <td className={`px-2 ${PROTO_COLORS[p.protocol] ?? ''}`}>{p.protocol}</td>
                <td className="px-2">{p.length}</td>
                <td className="max-w-[24rem] truncate px-2" title={p.info}>
                  {p.info}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex min-h-0 flex-[2] flex-col md:flex-row">
        {stream || stats ? (
          <div className="min-h-0 flex-1 overflow-auto p-2 text-xs">
            <div className="mb-2 flex items-center gap-2">
              <strong>
                {stream
                  ? `Flux TCP n° ${stream.index} : ${stream.client} ⇄ ${stream.server}`
                  : 'Statistiques'}
              </strong>
              <Button
                variant="ghost"
                className="ml-auto"
                onClick={() => {
                  setStream(null);
                  setStats(null);
                }}
              >
                Fermer
              </Button>
            </div>
            {stream && (
              <pre data-testid="tcp-stream" className="whitespace-pre-wrap break-all font-mono">
                {stream.segments.map((s, i) => (
                  <span key={i} className={s.from === 'client' ? 'text-accent' : 'text-ink'}>
                    {s.text}
                  </span>
                ))}
              </pre>
            )}
            {stats && (
              <Stats
                stats={stats}
                onFilter={(f) => {
                  setFilter(f);
                  void apply(f);
                }}
              />
            )}
          </div>
        ) : detail ? (
          <>
            <div
              className="min-h-0 flex-1 overflow-auto border-b border-line p-3 text-xs md:border-r md:border-b-0"
              aria-label="Détail du paquet"
            >
              {detail.summary.stream !== null && (
                <Button className="mb-2" onClick={() => void follow(detail.summary.stream!)}>
                  Suivre le flux TCP
                </Button>
              )}
              {detail.layers.map((l) => (
                <details
                  key={l.name}
                  open={l.name !== 'Ethernet II' && !l.name.startsWith('Trame')}
                  className="mb-1"
                >
                  <summary className="font-semibold">{l.name}</summary>
                  <ul className="ml-4 font-mono">
                    {l.fields.map((f, i) => (
                      <li key={i}>
                        <span className="text-ink-3">{f.name} :</span>{' '}
                        <span className="break-all">{f.value}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <HexDump base64={detail.bytesBase64} />
            </div>
          </>
        ) : (
          <p className="max-w-[70ch] p-3 text-sm text-ink-2 [&_code]:font-mono [&_code]:text-xs">
            Sélectionne un paquet pour voir ses couches et ses octets. Exemples de filtres :{' '}
            <code>http.request</code>, <code>tcp.stream == 3</code>,{' '}
            <code>ip.dst == 198.51.100.0/24</code>,{' '}
            <code>dns.qry.name contains &quot;cdn&quot;</code>.
          </p>
        )}
      </div>
    </div>
  );
}

function Stats({ stats, onFilter }: { stats: PcapStatsView; onFilter: (f: string) => void }) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section>
        <h3 className="mb-1 text-sm font-semibold">Protocoles</h3>
        <ul className="font-mono">
          {stats.protocols.map((p) => (
            <li key={p.name}>
              <button
                type="button"
                className="hover:text-accent"
                onClick={() => onFilter(p.name.toLowerCase())}
              >
                {p.name}
              </button>{' '}
              : {p.packets}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-semibold">Conversations</h3>
        <table className="font-mono">
          <tbody>
            {stats.conversations.slice(0, 15).map((c, i) => (
              <tr key={i}>
                <td className="pr-2">
                  <button
                    type="button"
                    className="hover:text-accent"
                    onClick={() =>
                      onFilter(`ip.addr == ${c.a.split(':')[0]} && ip.addr == ${c.b.split(':')[0]}`)
                    }
                  >
                    {c.a} ⇄ {c.b}
                  </button>
                </td>
                <td className="pr-2">{c.protocol}</td>
                <td className="pr-2">{c.packets} p.</td>
                <td>{c.bytes} o</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-semibold">Requêtes DNS</h3>
        <ul className="max-h-40 overflow-auto font-mono">
          {stats.dnsQueries.slice(0, 200).map((d) => (
            <li key={`${d.name}/${d.type}`} className="truncate" title={d.name}>
              {d.count}× {d.type} {d.name}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-semibold">Requêtes HTTP</h3>
        <ul className="font-mono">
          {stats.httpRequests.map((h) => (
            <li key={h.no}>
              <button
                type="button"
                className="hover:text-accent"
                onClick={() => onFilter(`frame.number == ${h.no}`)}
              >
                #{h.no}
              </button>{' '}
              {h.method} {h.host}
              {h.uri}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
