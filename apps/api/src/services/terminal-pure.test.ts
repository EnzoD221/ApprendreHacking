import { describe, expect, it } from 'vitest';
import { parseDockerHost } from '../config.ts';
import { createCommandMarkerParser, MARKER_PREFIX, programOf } from './command-marker.ts';
import { findScopeViolations } from './scope-check.ts';

const marker = (code: number, cmd: string) => `${MARKER_PREFIX}${code};${Buffer.from(cmd).toString('base64')}\x07`;

describe('marqueur OSC des commandes', () => {
  it('extrait la commande et la retire du flux affiché', () => {
    const p = createCommandMarkerParser();
    const r = p.feed(`operator\r\n${marker(0, 'whoami')}operator@attackbox:~$ `);
    expect(r.output).toBe('operator\r\noperator@attackbox:~$ ');
    expect(r.commands).toEqual([{ command: 'whoami', exitCode: 0 }]);
  });

  it('gère un marqueur coupé en plusieurs morceaux (y compris au milieu du préfixe)', () => {
    const p = createCommandMarkerParser();
    const full = `avant${marker(127, 'nmap -sT 172.30.66.20')}après`;
    const outputs: string[] = [];
    const commands = [];
    for (const ch of full) {
      const r = p.feed(ch);
      outputs.push(r.output);
      commands.push(...r.commands);
    }
    expect(outputs.join('')).toBe('avantaprès');
    expect(commands).toEqual([{ command: 'nmap -sT 172.30.66.20', exitCode: 127 }]);
  });

  it('décode les commandes UTF-8 et plusieurs marqueurs à la suite', () => {
    const p = createCommandMarkerParser();
    const r = p.feed(marker(0, 'echo « été »') + marker(1, 'false'));
    expect(r.commands.map((c) => c.command)).toEqual(['echo « été »', 'false']);
    expect(r.output).toBe('');
  });

  it('laisse passer les autres séquences ESC et ignore un marqueur corrompu', () => {
    const p = createCommandMarkerParser();
    const r = p.feed('\x1b[1;32mvert\x1b[0m\x1b]0;titre\x07' + `${MARKER_PREFIX}x;@@@\x07` + 'fin');
    expect(r.output).toBe('\x1b[1;32mvert\x1b[0m\x1b]0;titre\x07fin');
    expect(r.commands).toEqual([]);
  });

  it("restitue un début de marqueur jamais terminé à la fin du flux", () => {
    const p = createCommandMarkerParser();
    expect(p.feed('texte\x1b]69').output).toBe('texte');
    expect(p.flush()).toBe('\x1b]69');
  });

  it('identifie le binaire principal', () => {
    expect(programOf('nmap -sT 10.0.0.1')).toBe('nmap');
    expect(programOf('sudo /usr/bin/nmap -sT x')).toBe('nmap');
    expect(programOf('LANG=C grep -i x f | wc -l')).toBe('grep');
    expect(programOf('   ')).toBe('?');
  });
});

describe('détection des sorties de scope', () => {
  const scope = {
    in: ['172.30.66.20 (intranet.lab)'],
    out: ['172.30.66.1 (passerelle de lab_net = hôte Docker)', 'paie.corp.lab'],
    rules: [],
  };

  it('accepte une cible autorisée', () => {
    expect(findScopeViolations('nmap -sT -p- 172.30.66.20', scope)).toEqual([]);
    expect(findScopeViolations('curl -s http://intranet.lab:8080/robots.txt', scope)).toEqual([]);
  });

  it("signale l'IP interdite, une plage qui la contient, et un nom d'hôte interdit", () => {
    expect(findScopeViolations('ping -c1 172.30.66.1', scope)).toEqual([{ target: '172.30.66.1', forbidden: '172.30.66.1' }]);
    expect(findScopeViolations('nmap -sT 172.30.66.0/24', scope)).toEqual([{ target: '172.30.66.0/24', forbidden: '172.30.66.1' }]);
    expect(findScopeViolations('curl http://paie.corp.lab/', scope)).toHaveLength(1);
  });

  it("ne confond pas 172.30.66.10 ou 172.30.66.100 avec 172.30.66.1", () => {
    expect(findScopeViolations('nc -vz 172.30.66.10 22; nc -vz 172.30.66.100 22', scope)).toEqual([]);
  });

  it('gère une plage interdite (CIDR) côté scope', () => {
    const s = { in: [], out: ['10.10.20.0/28 sauf accord écrit'], rules: [] };
    expect(findScopeViolations('nmap 10.10.20.5', s)).toHaveLength(1);
    expect(findScopeViolations('nmap 10.10.20.17', s)).toEqual([]);
  });
});

describe('MJH_DOCKER_HOST', () => {
  it('choisit le pipe nommé Docker Desktop sous Windows et le socket Unix ailleurs', () => {
    expect(parseDockerHost(undefined, 'win32')).toEqual({ kind: 'socket', path: '\\\\.\\pipe\\docker_engine' });
    expect(parseDockerHost(undefined, 'linux')).toEqual({ kind: 'socket', path: '/var/run/docker.sock' });
    expect(parseDockerHost('npipe:////./pipe/dockerDesktopLinuxEngine', 'win32')).toEqual({
      kind: 'socket',
      path: '\\\\.\\pipe\\dockerDesktopLinuxEngine',
    });
  });

  it("n'accepte TCP que sur la boucle locale", () => {
    expect(parseDockerHost('tcp://localhost:2375')).toEqual({ kind: 'tcp', host: '127.0.0.1', port: 2375 });
    expect(() => parseDockerHost('tcp://192.168.1.10:2375')).toThrow(/local/);
    expect(() => parseDockerHost('ssh://user@host')).toThrow(/non reconnu/);
  });
});

describe('ordre sortie / commande', () => {
  it('place la commande entre sa sortie et le prompt suivant', () => {
    const p = createCommandMarkerParser();
    const r = p.feed(`résultat\r\n${marker(0, 'ls')}$ `);
    expect(r.parts).toEqual([
      { kind: 'output', data: 'résultat\r\n' },
      { kind: 'command', command: { command: 'ls', exitCode: 0 } },
      { kind: 'output', data: '$ ' },
    ]);
  });
});
