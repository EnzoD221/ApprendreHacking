import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Faux moteur Docker (API HTTP minimale) pour les tests d'intégration et l'E2E Playwright :
 * il simule l'AttackBox et un shell très simple, y compris le marqueur OSC du PROMPT_COMMAND.
 * Aucun processus n'est lancé : tout est simulé en mémoire.
 *
 * Usage autonome : tsx src/test/fake-docker.ts --port 2399
 */

export interface FakeContainer {
  id: string;
  name: string;
  running: boolean;
  labels: Record<string, string>;
  /** Corps de création (labs) : permet de vérifier les limites demandées par l'API. */
  body?: CreateBody;
  networks?: Record<string, string>;
  created?: number;
}

export interface CreateBody {
  Image: string;
  Env: string[];
  Labels: Record<string, string>;
  HostConfig: Record<string, unknown> & { NetworkMode: string };
  NetworkingConfig: { EndpointsConfig: Record<string, { IPAMConfig: { IPv4Address: string } }> };
  [key: string]: unknown;
}

export interface FakeNetwork {
  id: string;
  name: string;
  internal: boolean;
  labels: Record<string, string>;
  subnet?: string;
}

export interface FakeDocker {
  server: Server;
  port: number;
  containers: Map<string, FakeContainer>;
  networks: Map<string, FakeNetwork>;
  /** Images locales : référence → labels. */
  images: Map<string, Record<string, string>>;
  /** Requêtes d'écriture reçues, dans l'ordre (« MÉTHODE /chemin »). */
  writes: string[];
  /** Réponse d'erreur forcée pour les requêtes dont « MÉTHODE /chemin » contient le texte. */
  failOn: { match: string; status: number; message: string } | null;
  osType: 'linux' | 'windows';
  execs: Map<string, { containerId: string; user: string; env: string[]; size?: { cols: number; rows: number } }>;
  close(): Promise<void>;
}

const PROMPT = '\x1b[1;32moperator@attackbox\x1b[0m:\x1b[1;34m~\x1b[0m$ ';

function marker(exitCode: number, command: string): string {
  return `\x1b]6973;${exitCode};${Buffer.from(command, 'utf8').toString('base64')}\x07`;
}

function runFakeCommand(line: string): { out: string; code: number; exit?: boolean } {
  const [cmd = '', ...args] = line.trim().split(/\s+/);
  switch (cmd) {
    case 'whoami':
      return { out: 'operator\r\n', code: 0 };
    case 'id':
      return { out: 'uid=1000(operator) gid=1000(audit) groups=1000(audit)\r\n', code: 0 };
    case 'pwd':
      return { out: '/home/operator\r\n', code: 0 };
    case 'echo':
      return { out: `${args.join(' ')}\r\n`, code: 0 };
    case 'ls':
      return { out: 'mission\r\n', code: 0 };
    case 'nmap':
      return {
        out: 'Starting Nmap ( https://nmap.org ) [simulation]\r\nPORT     STATE SERVICE\r\n8080/tcp open  http-proxy\r\nNmap done: 1 IP address (1 host up)\r\n',
        code: 0,
      };
    case 'curl': {
      if (line.includes('statut.lab:8088')) return { out: 'curl: (7) Failed to connect to statut.lab port 8088\r\n', code: 7 };
      if (line.includes('stocks.lab:8090')) return { out: '{ "erreur": "jeton_expire" }\r\n', code: 0 };
      return { out: 'curl: (6) Could not resolve host\r\n', code: 6 };
    }
    case 'exit':
      return { out: 'exit\r\n', code: 0, exit: true };
    default:
      return { out: `bash: ${cmd}: command not found\r\n`, code: 127 };
  }
}

function attachShell(socket: Duplex): void {
  let line = '';
  socket.write('Bienvenue sur l’AttackBox simulée (tests).\r\n' + PROMPT);
  socket.on('data', (buf: Buffer) => {
    for (const ch of buf.toString('utf8')) {
      if (ch === '\r' || ch === '\n') {
        socket.write('\r\n');
        const command = line;
        line = '';
        if (!command.trim()) {
          socket.write(PROMPT);
          continue;
        }
        const r = runFakeCommand(command);
        socket.write(r.out);
        if (r.exit) {
          socket.end();
          return;
        }
        socket.write(marker(r.code, command) + PROMPT);
      } else if (ch === '\x7f') {
        if (line) {
          line = line.slice(0, -1);
          socket.write('\b \b');
        }
      } else if (ch === '\x03') {
        line = '';
        socket.write('^C\r\n' + PROMPT);
      } else if (ch >= ' ') {
        line += ch;
        socket.write(ch);
      }
    }
  });
  socket.on('error', () => undefined);
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

export async function startFakeDocker(opts: { port?: number; running?: boolean; labels?: Record<string, string> } = {}): Promise<FakeDocker> {
  const containers = new Map<string, FakeContainer>();
  const execs: FakeDocker['execs'] = new Map();
  containers.set('mjh-attackbox', {
    id: 'c0ffee0000000000000000000000000000000000000000000000000000000001',
    name: 'mjh-attackbox',
    running: opts.running ?? true,
    labels: opts.labels ?? { 'monjeuhack.managed': 'true', 'monjeuhack.role': 'attackbox' },
  });
  const networks: FakeDocker['networks'] = new Map([
    ['monjeuhack_lab_net', { id: 'net-lab', name: 'monjeuhack_lab_net', internal: true, labels: { 'com.docker.compose.network': 'lab_net' } }],
  ]);
  const images: FakeDocker['images'] = new Map(
    ['lab-statut', 'lab-jetons', 'lab-coffre', 'lab-bastion'].map((i) => [
      `monjeuhack/${i}:phase5`,
      { 'monjeuhack.managed': 'true', 'monjeuhack.image': i },
    ]),
  );
  const state: Pick<FakeDocker, 'writes' | 'failOn' | 'osType'> = { writes: [], failOn: null, osType: 'linux' };
  const findNet = (ref: string) => [...networks.values()].find((n) => n.name === ref || n.id === ref);
  const find = (ref: string) => [...containers.values()].find((c) => c.name === ref || c.id === ref);
  let seq = 0;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://docker');
    const parts = url.pathname.split('/').filter(Boolean);
    const body = await readBody(req);
    const line = `${req.method} ${url.pathname}`;
    if (req.method !== 'GET') state.writes.push(line);
    if (state.failOn && line.includes(state.failOn.match)) return json(res, state.failOn.status, { message: state.failOn.message });
    const done = (status = 204) => {
      res.writeHead(status);
      res.end();
    };

    if (req.method === 'GET' && url.pathname === '/_ping') {
      res.writeHead(200, { 'content-type': 'text/plain', ostype: state.osType });
      res.end('OK');
      return;
    }
    if (parts[0] === 'images' && parts.at(-1) === 'json') {
      const labels = images.get(parts.slice(1, -1).join('/'));
      return labels ? json(res, 200, { Config: { Labels: labels } }) : json(res, 404, { message: 'No such image' });
    }
    if (parts[0] === 'networks' && parts[1]) {
      if (parts[1] === 'create') {
        const b = JSON.parse(body) as { Name: string; Internal: boolean; Labels: Record<string, string>; IPAM: { Config: { Subnet: string }[] } };
        networks.set(b.Name, { id: `net${++seq}`, name: b.Name, internal: b.Internal, labels: b.Labels, subnet: b.IPAM.Config[0]!.Subnet });
        return json(res, 201, { Id: `net${seq}` });
      }
      const n = findNet(decodeURIComponent(parts[1]));
      if (!n) return json(res, 404, { message: `network ${parts[1]} not found` });
      if (req.method === 'GET') return json(res, 200, { Id: n.id, Name: n.name, Internal: n.internal, Labels: n.labels });
      if (req.method === 'DELETE') {
        if ([...containers.values()].some((c) => c.networks?.[n.name])) return json(res, 403, { message: 'network has active endpoints' });
        networks.delete(n.name);
        return done();
      }
      if (parts[2] === 'connect') {
        const b = JSON.parse(body) as { Container: string; EndpointConfig: { IPAMConfig: { IPv4Address: string } } };
        const c = find(b.Container);
        if (!c) return json(res, 404, { message: 'No such container' });
        c.networks = { ...c.networks, [n.name]: b.EndpointConfig.IPAMConfig.IPv4Address };
        return done(200);
      }
    }
    if (line === 'GET /containers/json') {
      const wanted = (JSON.parse(url.searchParams.get('filters') ?? '{}') as { label?: string[] }).label ?? [];
      const rows = [...containers.values()].filter((c) => wanted.every((w) => c.labels[w.slice(0, w.indexOf('='))] === w.slice(w.indexOf('=') + 1)));
      return json(res, 200, rows.map((c) => ({ Id: c.id, Names: [`/${c.name}`], State: c.running ? 'running' : 'exited', Labels: c.labels, Created: c.created ?? 0 })));
    }
    if (line === 'POST /containers/create') {
      const name = url.searchParams.get('name') ?? '';
      const b = JSON.parse(body) as CreateBody;
      if (containers.has(name)) return json(res, 409, { message: `Conflict. The container name "/${name}" is already in use` });
      if (!images.has(b.Image)) return json(res, 404, { message: `No such image: ${b.Image}` });
      const id = `lab${++seq}`;
      const nets = Object.entries(b.NetworkingConfig.EndpointsConfig).map(([n, e]) => [n, e.IPAMConfig.IPv4Address]);
      containers.set(name, { id, name, running: false, labels: b.Labels, body: b, networks: Object.fromEntries(nets), created: Math.floor(Date.now() / 1000) });
      return json(res, 201, { Id: id });
    }
    if (parts[0] === 'containers' && parts[1]) {
      const c = find(decodeURIComponent(parts[1]));
      if (!c) return json(res, 404, { message: `No such container: ${parts[1]}` });
      if (req.method === 'GET' && parts[2] === 'json') {
        return json(res, 200, { Id: c.id, Name: `/${c.name}`, State: { Running: c.running }, Config: { Labels: c.labels } });
      }
      if (req.method === 'DELETE') {
        containers.delete(c.name);
        return done();
      }
      if (req.method === 'POST' && parts[2] === 'start') {
        c.running = true;
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === 'POST' && parts[2] === 'exec') {
        if (!c.running) return json(res, 409, { message: `Container ${c.id} is not running` });
        const spec = JSON.parse(body || '{}') as { User?: string; Env?: string[] };
        const id = `exec${++seq}`;
        execs.set(id, { containerId: c.id, user: spec.User ?? '', env: spec.Env ?? [] });
        return json(res, 201, { Id: id });
      }
    }
    if (parts[0] === 'exec' && parts[1] && parts[2] === 'resize' && req.method === 'POST') {
      const e = execs.get(parts[1]);
      if (!e) return json(res, 404, { message: 'No such exec instance' });
      e.size = { cols: Number(url.searchParams.get('w')), rows: Number(url.searchParams.get('h')) };
      res.writeHead(200);
      res.end();
      return;
    }
    json(res, 404, { message: `page not found: ${req.method} ${url.pathname}` });
  });

  // POST /exec/<id>/start avec « Upgrade: tcp » : connexion détournée (hijack), comme le vrai moteur.
  const hijacked = new Set<Duplex>();
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    hijacked.add(socket);
    socket.on('close', () => hijacked.delete(socket));
    const parts = (req.url ?? '').split('?')[0]!.split('/').filter(Boolean);
    const exec = parts[0] === 'exec' && parts[2] === 'start' ? execs.get(parts[1] ?? '') : undefined;
    if (!exec) {
      socket.end('HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}');
      return;
    }
    // Le corps JSON de la requête précède le flux : on le consomme avant d'attacher le shell.
    let toSkip = Number(req.headers['content-length'] ?? 0);
    const skipped = Math.min(toSkip, head.length);
    toSkip -= skipped;
    const rest = head.subarray(skipped);
    socket.write('HTTP/1.1 101 UPGRADED\r\nContent-Type: application/vnd.docker.raw-stream\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n');
    const start = () => {
      attachShell(socket);
      if (rest.length) socket.emit('data', rest);
    };
    if (toSkip === 0) return start();
    const onData = (buf: Buffer) => {
      if (buf.length <= toSkip) {
        toSkip -= buf.length;
        if (toSkip === 0) {
          socket.off('data', onData);
          start();
        }
        return;
      }
      socket.off('data', onData);
      const remaining = buf.subarray(toSkip);
      toSkip = 0;
      attachShell(socket);
      socket.emit('data', remaining);
    };
    socket.on('data', onData);
  });

  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return Object.assign(state, {
    server,
    port,
    containers,
    networks,
    images,
    execs,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of hijacked) s.destroy();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  });
}

// Lancement autonome (E2E Playwright).
const sameFile = (a: string, b: string) =>
  process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);
if (process.argv[1] && sameFile(fileURLToPath(import.meta.url), process.argv[1])) {
  const idx = process.argv.indexOf('--port');
  const port = idx > 0 ? Number(process.argv[idx + 1]) : 2399;
  const fake = await startFakeDocker({ port });
  console.log(`Faux moteur Docker (simulation) sur tcp://127.0.0.1:${fake.port}`);
}
