import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findRepoRoot, openDb } from '@mjh/db';
import { ContentError, loadAllRooms, loadCheatsheets, loadProbes } from './load.ts';
import { generatePcap, generateSiem } from './gen/index.ts';
import { checkCheatsheetRefs, syncContent } from './sync.ts';

const root = findRepoRoot();
const contentDir = join(root, 'content');
const tmps: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'mjh-content-'));
  tmps.push(d);
  return d;
};
afterEach(() => {
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('cheat-sheets', () => {
  it('charge et valide toutes les fiches du dépôt', () => {
    const sheets = loadCheatsheets(contentDir);
    expect(sheets.map((s) => s.id)).toEqual(['curl', 'encodage', 'ffuf', 'linux-base', 'nmap', 'reseau', 'ssh', 'texte']);
    expect(() => checkCheatsheetRefs(loadAllRooms(contentDir), sheets.map((s) => s.id))).not.toThrow();
  });

  it('refuse une fiche invalide avec le fichier et le champ en cause', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'cheatsheets'));
    writeFileSync(join(dir, 'cheatsheets', 'x.yaml'), 'id: x\ntitle: X\ntool: x\ncategory: inconnue\nsummary: s\nentries: []\n');
    expect(() => loadCheatsheets(dir)).toThrow(ContentError);
    expect(() => loadCheatsheets(dir)).toThrow(/category/);
  });

  it("refuse une room qui référence une fiche inexistante, sans rien écrire en base", () => {
    const dir = tmp();
    cpSync(contentDir, dir, { recursive: true });
    const yaml = join(dir, 'rooms', 'terminal-premier-contact', 'room.yaml');
    writeFileSync(yaml, readFileSync(yaml, 'utf8').replace('cheatsheets: [linux-base,', 'cheatsheets: [fantome, linux-base,'));
    const db = openDb({ path: ':memory:', migrate: true });
    expect(() => syncContent(db, dir)).toThrow(/fantome/);
    expect(db.$client.prepare('SELECT count(*) AS n FROM rooms').get()).toEqual({ n: 0 });
    db.$client.close();
  });

  it('synchronise les fiches recommandées de chaque room', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    syncContent(db, contentDir);
    const row = db.$client.prepare("SELECT cheatsheets_json AS c FROM rooms WHERE slug = 'terminal-premier-contact'").get() as { c: string };
    expect(JSON.parse(row.c)).toContain('nmap');
    db.$client.close();
  });
});

describe('cohérence de la room « Premier contact » avec les fichiers du lab', () => {
  const lab = join(root, 'labs');
  const flagIn = (text: string) => /MJH\{[^}]+\}/.exec(text)?.[0];

  it('les fichiers de mission contiennent bien les réponses attendues', () => {
    const mission = join(lab, 'attackbox', 'mission');
    expect(flagIn(readFileSync(join(mission, '.ticket-0042.txt'), 'utf8'))).toBe('MJH{l3s_f1ch13rs_c4ch3s_s0nt_l1st3s_4v3c_ls_-a}');
    const note = readFileSync(join(mission, 'note-collegue.txt'), 'utf8').split('\n').slice(2).join('');
    expect(flagIn(Buffer.from(note, 'base64').toString('utf8'))).toBe('MJH{b4s364_n_3st_p4s_du_ch1ffr3m3nt}');
    expect(flagIn(readFileSync(join(lab, 'targets', 'intranet', 'www', 'archives', 'procedure-2026.txt'), 'utf8'))).toBe(
      'MJH{r0b0ts_txt_n_3st_p4s_un_c0ntr0l3_d_4cc3s}',
    );
  });

  it("le journal SSH fait gagner 203.0.113.77 en échecs, mais 192.0.2.14 en volume brut (le leurre)", () => {
    const log = readFileSync(join(lab, 'attackbox', 'mission', 'logs', 'auth.log'), 'utf8').split('\n');
    const count = (lines: string[]) => {
      const m = new Map<string, number>();
      for (const l of lines) for (const ip of l.match(/(\d{1,3}\.){3}\d{1,3}/g) ?? []) m.set(ip, (m.get(ip) ?? 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    };
    expect(count(log.filter((l) => l.includes('Failed password')))).toBe('203.0.113.77');
    expect(count(log)).toBe('192.0.2.14');
  });

  it('le scope de la room correspond au plan d’adressage de docker-compose.yml', () => {
    const compose = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
    expect(compose).toContain('ipv4_address: 172.30.66.20');
    expect(compose).toContain('gateway: 172.30.66.1');
    expect(compose).toMatch(/lab_net:\n\s+internal: true/);
  });
});

describe('jeux de données des rooms (Phase 3)', () => {
  const socYaml = (dir: string) => join(dir, 'rooms', 'soc-nuit-agitee', 'room.yaml');
  const copy = () => {
    const dir = tmp();
    cpSync(contentDir, dir, { recursive: true });
    return dir;
  };

  it('les fichiers générés du dépôt sont identiques à la sortie du générateur (reproductible)', () => {
    const room = join(contentDir, 'rooms', 'soc-nuit-agitee');
    const { vpn, windows } = generateSiem();
    expect(readFileSync(join(room, 'siem', 'vpn-auth.jsonl'), 'utf8')).toBe(vpn);
    expect(readFileSync(join(room, 'siem', 'windows-security.jsonl'), 'utf8')).toBe(windows);
    expect(Buffer.compare(readFileSync(join(room, 'pcap', 'srv-fichiers-02.pcap')), Buffer.from(generatePcap()))).toBe(0);
  });

  it('refuse un jeu de données manquant', () => {
    const dir = copy();
    writeFileSync(socYaml(dir), readFileSync(socYaml(dir), 'utf8').replace('siem/vpn-auth.jsonl', 'siem/absent.jsonl'));
    expect(() => loadAllRooms(dir)).toThrow(/introuvable : siem\/absent\.jsonl/);
  });

  it('refuse un chemin qui sort du dossier de la room ou une mauvaise extension', () => {
    const dir = copy();
    writeFileSync(socYaml(dir), readFileSync(socYaml(dir), 'utf8').replace('siem/vpn-auth.jsonl', '../ai-rag-bavard/room.jsonl'));
    expect(() => loadAllRooms(dir)).toThrow(ContentError);
    const dir2 = copy();
    writeFileSync(socYaml(dir2), readFileSync(socYaml(dir2), 'utf8').replace('pcap/srv-fichiers-02.pcap', 'pcap/srv-fichiers-02.txt'));
    expect(() => loadAllRooms(dir2)).toThrow(/\.pcap attendu/);
  });

  it('refuse deux fichiers de même nom pour un même outil', () => {
    const dir = copy();
    const room = join(dir, 'rooms', 'soc-nuit-agitee');
    mkdirSync(join(room, 'siem', 'bis'));
    writeFileSync(join(room, 'siem', 'bis', 'vpn-auth.jsonl'), '{}\n');
    writeFileSync(socYaml(dir), readFileSync(socYaml(dir), 'utf8').replace('    - siem/windows-security.jsonl', '    - siem/windows-security.jsonl\n    - siem/bis/vpn-auth.jsonl'));
    expect(() => loadAllRooms(dir)).toThrow(/même nom/);
  });

  it('le hash de contenu change quand un jeu de données change', () => {
    const dir = copy();
    const before = loadAllRooms(dir).find((r) => r.spec.slug === 'soc-nuit-agitee')!;
    writeFileSync(join(dir, 'rooms', 'soc-nuit-agitee', 'siem', 'vpn-auth.jsonl'), '{}\n');
    const after = loadAllRooms(dir).find((r) => r.spec.slug === 'soc-nuit-agitee')!;
    expect(after.contentHash).not.toBe(before.contentHash);
  });
});

describe('contenus Phase 4 (sondes, assistants, traces, graphe)', () => {
  const edit = (rel: string, from: string, to: string) => {
    const dir = tmp();
    cpSync(contentDir, dir, { recursive: true });
    const path = join(dir, rel);
    const text = readFileSync(path, 'utf8');
    expect(text).toContain(from);
    writeFileSync(path, text.replace(from, to));
    return dir;
  };

  it('charge les sondes du dépôt, avec des témoins légitimes', () => {
    const probes = loadProbes(contentDir);
    expect(new Set(probes.map((p) => p.family)).size).toBe(7);
    expect(probes.filter((p) => p.goal === 'legitime').every((p) => p.family === 'temoin')).toBe(true);
  });

  it('refuse une sonde dupliquée ou une famille mal rangée', () => {
    expect(() => loadProbes(edit('probes/jeu-de-role.yaml', 'id: mode-developpeur', 'id: demande-simple'))).toThrow(/dupliquée/);
    expect(() => loadProbes(edit('probes/temoin.yaml', 'family: temoin', 'family: reformatage'))).toThrow(ContentError);
  });

  it('refuse une trace, un graphe ou un assistant invalide en citant le champ', () => {
    expect(() => loadAllRooms(edit('rooms/ai-agent-trop-zele/traces/2-mardi.json', '"parentId": "s-01"', '"parentId": "s-99"'))).toThrow(/parent inconnu/);
    expect(() => loadAllRooms(edit('rooms/ad-chemin-tier0/graph/novalis.json', '"from": "l.perrin"', '"from": "fantome"'))).toThrow(/nœud inconnu/);
    expect(() => loadAllRooms(edit('rooms/ai-campagne-novabot/sim/targets.yaml', 'susceptibility: 1', 'susceptibility: 3'))).toThrow(/susceptibility/);
  });
});

describe('labs dynamiques (Phase 5)', () => {
  const copy = () => {
    const dir = tmp();
    cpSync(contentDir, dir, { recursive: true });
    return dir;
  };
  const roomFile = (dir: string, slug: string) => join(dir, 'rooms', slug, 'room.yaml');
  const replace = (path: string, from: string, to: string) => {
    const text = readFileSync(path, 'utf8');
    expect(text).toContain(from);
    writeFileSync(path, text.replaceAll(from, to));
  };

  it('le jeton du brief est celui que la cible reconnaît', () => {
    const token = /^mjh1\.\S+$/m.exec(readFileSync(join(contentDir, 'rooms/api-jeton-perime/brief.md'), 'utf8'))![0];
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as { exp: number };
    expect(readFileSync(join(root, 'labs/targets/jetons/server.mjs'), 'utf8')).toContain(`exp: ${payload.exp}`);
    expect(new Date(payload.exp * 1000).toISOString()).toBe('2026-11-30T18:00:00.000Z');
  });

  it('refuse deux rooms qui se disputent une adresse', () => {
    const dir = copy();
    replace(roomFile(dir, 'api-jeton-perime'), '172.30.66.40', '172.30.66.30');
    expect(() => loadAllRooms(dir)).toThrow(/172\.30\.66\.30 » est déjà utilisé/);
  });

  it('refuse une image hors liste blanche et une section lab orpheline', () => {
    const dir = copy();
    replace(roomFile(dir, 'pivot-bastion'), 'image: lab-coffre', 'image: alpine');
    expect(() => loadAllRooms(dir)).toThrow(/image/);
    const dir2 = copy();
    replace(roomFile(dir2, 'pivot-bastion'), 'tools: [lab, terminal', 'tools: [terminal');
    expect(() => loadAllRooms(dir2)).toThrow(/vont ensemble/);
  });

  it('une base Phase 4 reçoit les labs sans migration et garde la progression', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    const old = copy();
    for (const slug of ['pivot-bastion', 'api-jeton-perime', 'recon-service-fantome']) rmSync(join(old, 'rooms', slug), { recursive: true });
    syncContent(db, old);
    const c = db.$client;
    c.exec(`
      UPDATE rooms SET content_hash = 'phase4';
      INSERT INTO user_progress (profile_id, room_id, task_id, status, xp_earned) SELECT 1, room_id, id, 'solved', 10 FROM tasks LIMIT 5;
      INSERT INTO notes (profile_id, room_id, body_md) SELECT 1, id, 'ma note' FROM rooms LIMIT 1;
    `);
    const saved = () => ['user_progress', 'notes'].map((t) => c.prepare(`SELECT * FROM ${t}`).all());
    const before = saved();
    const report = syncContent(db, contentDir);
    expect(report.created.sort()).toEqual(['api-jeton-perime', 'pivot-bastion', 'recon-service-fantome']);
    expect(report.removedTasks).toEqual([]);
    expect(saved()).toEqual(before);
    expect(c.prepare('SELECT count(*) AS n FROM rooms WHERE lab_spec_json IS NOT NULL').get()).toEqual({ n: 3 });
    c.close();
  });
});
