import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { openDb } from './client.ts';
import { MIGRATIONS_DIR } from './paths.ts';
import { campaignAttempts, campaigns, commandLog, profile, proxyHistory, reportFindings, reports, rooms } from './schema.ts';

describe('node:sqlite + Drizzle', () => {
  it('applique les migrations et respecte les contraintes', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    expect(db.select().from(profile).all()).toHaveLength(1);
    const insertBadRoom = () =>
      db
        .insert(rooms)
        .values({ slug: 'x', title: 'x', summary: 'x', domain: 'inconnu', mode: 'ctf', difficulty: 1, estimatedMin: 10, briefMd: '', contentHash: 'h' })
        .run();
    expect(insertBadRoom).toThrow(/CHECK/);
    db.$client.close();
  });

  it('annule une transaction en erreur et gère l’imbrication', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    expect(() =>
      db.transaction(() => {
        db.update(profile).set({ displayName: 'avant' }).where(eq(profile.id, 1)).run();
        throw new Error('échec');
      }),
    ).toThrow('échec');
    expect(db.select().from(profile).get()?.displayName).toBe('operator');

    db.transaction(() => {
      db.update(profile).set({ displayName: 'externe' }).where(eq(profile.id, 1)).run();
      expect(() =>
        db.transaction(() => {
          db.update(profile).set({ displayName: 'interne' }).where(eq(profile.id, 1)).run();
          throw new Error('interne');
        }),
      ).toThrow('interne');
    });
    expect(db.select().from(profile).get()?.displayName).toBe('externe');
    db.$client.close();
  });

  it('renvoie booléens et lignes en mode tableau (relations Drizzle)', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    const rows = db.select({ id: profile.id, name: profile.displayName }).from(profile).all();
    expect(rows).toEqual([{ id: 1, name: 'operator' }]);
    db.$client.close();
  });
});

describe('migration 0002 : terminal (command_log, cheat-sheets)', () => {
  const newRoom = (db: ReturnType<typeof openDb>) =>
    db
      .insert(rooms)
      .values({ slug: 'r', title: 'R', summary: 'S', domain: 'recon', mode: 'ctf', difficulty: 1, estimatedMin: 10, briefMd: '', contentHash: 'h' })
      .returning({ id: rooms.id, cheatsheetsJson: rooms.cheatsheetsJson })
      .get();

  it('ajoute rooms.cheatsheets_json avec une valeur par défaut', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    expect(newRoom(db).cheatsheetsJson).toBe('[]');
    db.$client.close();
  });

  it('enregistre une commande et applique les contraintes CHECK', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    const room = newRoom(db);
    const row = db
      .insert(commandLog)
      .values({ profileId: 1, roomId: room.id, sessionId: 's1', command: 'nmap -sT 10.0.0.1', program: 'nmap', exitCode: 0 })
      .returning()
      .get();
    expect(row.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(() => db.insert(commandLog).values({ profileId: 1, sessionId: 's', command: '', program: 'x' }).run()).toThrow(/CHECK/);
    expect(() =>
      db.insert(commandLog).values({ profileId: 1, sessionId: 's', command: 'x'.repeat(2001), program: 'x' }).run(),
    ).toThrow(/CHECK/);
    expect(() => db.insert(commandLog).values({ profileId: 99, sessionId: 's', command: 'ls', program: 'ls' }).run()).toThrow(/FOREIGN KEY/);
    db.$client.close();
  });

  it('conserve l’historique quand une room disparaît (room_id → NULL)', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    const room = newRoom(db);
    db.insert(commandLog).values({ profileId: 1, roomId: room.id, sessionId: 's', command: 'ls', program: 'ls' }).run();
    db.delete(rooms).where(eq(rooms.id, room.id)).run();
    expect(db.select().from(commandLog).all()).toMatchObject([{ command: 'ls', roomId: null }]);
    db.delete(profile).where(eq(profile.id, 1)).run();
    expect(db.select().from(commandLog).all()).toHaveLength(0); // cascade sur le profil
    db.$client.close();
  });

  it('applique les migrations de façon idempotente sur un fichier existant', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mjh-mig-'));
    try {
      const path = join(dir, 'm.db');
      openDb({ path, migrate: true }).$client.close();
      const db = openDb({ path, migrate: true });
      const tables = db.$client.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[];
      expect(tables.map((t) => t.name)).toContain('command_log');
      db.$client.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('migration 0003 : outils pro (historique proxy, rapports, findings)', () => {
  const setup = () => {
    const db = openDb({ path: ':memory:', migrate: true });
    const room = db
      .insert(rooms)
      .values({ slug: 'r', title: 'R', summary: 'S', domain: 'web_api', mode: 'ctf', difficulty: 1, estimatedMin: 10, briefMd: '', contentHash: 'h' })
      .returning({ id: rooms.id, datasetsJson: rooms.datasetsJson })
      .get();
    return { db, room };
  };
  const finding = (reportId: number, over: Partial<typeof reportFindings.$inferInsert> = {}) => ({
    reportId,
    position: 1,
    title: 'Injection SQL',
    cvssVector: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N',
    cvssScore: 9.3,
    severity: 'Critical',
    ...over,
  });

  it('ajoute rooms.datasets_json et enregistre un échange du proxy', () => {
    const { db, room } = setup();
    expect(room.datasetsJson).toBe('{}');
    const row = db
      .insert(proxyHistory)
      .values({ profileId: 1, roomId: room.id, source: 'repeater', method: 'GET', host: 'shop.lab', target: '/', requestRaw: 'GET / HTTP/1.1', status: 200 })
      .returning()
      .get();
    expect(row).toMatchObject({ responseHeadersJson: '[]', length: 0 });
    const bad = { profileId: 1, roomId: room.id, method: 'GET', host: 'h', target: '/', requestRaw: 'x', status: 200 };
    expect(() => db.insert(proxyHistory).values({ ...bad, source: 'curl' }).run()).toThrow(/CHECK/);
    expect(() => db.insert(proxyHistory).values({ ...bad, source: 'browser', status: 600 }).run()).toThrow(/CHECK/);
    expect(() => db.insert(proxyHistory).values({ ...bad, source: 'browser', requestRaw: '' }).run()).toThrow(/CHECK/);
    db.delete(rooms).where(eq(rooms.id, room.id)).run();
    expect(db.select().from(proxyHistory).all()).toHaveLength(0); // l'historique suit la room
    db.$client.close();
  });

  it('contraintes des rapports et findings (score, sévérité, vecteur, statut)', () => {
    const { db } = setup();
    expect(() => db.insert(reports).values({ profileId: 1, title: '' }).run()).toThrow(/CHECK/);
    expect(() => db.insert(reports).values({ profileId: 1, title: 'R', status: 'publié' }).run()).toThrow(/CHECK/);
    const r = db.insert(reports).values({ profileId: 1, title: 'R' }).returning().get();
    expect(r.status).toBe('draft');
    db.insert(reportFindings).values(finding(r.id)).run();
    expect(() => db.insert(reportFindings).values(finding(r.id, { cvssScore: 10.5 })).run()).toThrow(/CHECK/);
    expect(() => db.insert(reportFindings).values(finding(r.id, { severity: 'Grave' })).run()).toThrow(/CHECK/);
    expect(() => db.insert(reportFindings).values(finding(r.id, { cvssVector: 'CVSS:3.1/AV:N' })).run()).toThrow(/CHECK/);
    expect(() => db.insert(reportFindings).values(finding(r.id, { status: 'closed' })).run()).toThrow(/CHECK/);
    db.delete(reports).where(eq(reports.id, r.id)).run();
    expect(db.select().from(reportFindings).all()).toHaveLength(0); // cascade
    db.$client.close();
  });

  it('un seul rapport par room, rapports libres illimités, room supprimée → rapport conservé', () => {
    const { db, room } = setup();
    db.insert(reports).values({ profileId: 1, roomId: room.id, title: 'A' }).run();
    expect(() => db.insert(reports).values({ profileId: 1, roomId: room.id, title: 'B' }).run()).toThrow(/UNIQUE/);
    db.insert(reports).values({ profileId: 1, title: 'Libre 1' }).run();
    db.insert(reports).values({ profileId: 1, title: 'Libre 2' }).run();
    db.delete(rooms).where(eq(rooms.id, room.id)).run();
    expect(db.select({ title: reports.title, roomId: reports.roomId }).from(reports).all()).toEqual([
      { title: 'A', roomId: null },
      { title: 'Libre 1', roomId: null },
      { title: 'Libre 2', roomId: null },
    ]);
    db.$client.close();
  });
});

describe('migration 0004 : campagnes IA', () => {
  it('préserve les données d’une base Phase 3 existante', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mjh-mig4-'));
    try {
      // Base arrêtée à la migration 0003, comme celle d'un poste resté en Phase 3.
      const old = join(dir, 'drizzle');
      cpSync(MIGRATIONS_DIR, old, { recursive: true });
      const journal = join(old, 'meta', '_journal.json');
      const j = JSON.parse(readFileSync(journal, 'utf8')) as { entries: { idx: number }[] };
      writeFileSync(journal, JSON.stringify({ ...j, entries: j.entries.filter((e) => e.idx <= 3) }));
      const path = join(dir, 'p3.db');
      const before = openDb({ path });
      migrate(before, { migrationsFolder: old });
      const has = (db: typeof before) =>
        db.$client.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'campaigns'").get();
      expect(has(before)).toEqual({ n: 0 });
      const c = before.$client;
      c.exec(`
        INSERT INTO profile (id, streak_best) VALUES (1, 12);
        INSERT INTO rooms (id, slug, title, summary, domain, mode, difficulty, estimated_min, brief_md, content_hash)
          VALUES (1, 'r', 'R', 'S', 'recon', 'ctf', 1, 10, '', 'h');
        INSERT INTO tasks (id, room_id, position, key, title, body_md, answer_type) VALUES (1, 1, 1, 'k', 'T', '', 'text');
        INSERT INTO user_progress (profile_id, room_id, task_id, status, xp_earned) VALUES (1, 1, 1, 'solved', 25);
        INSERT INTO notes (profile_id, room_id, body_md) VALUES (1, 1, 'ma note');
        INSERT INTO reports (id, profile_id, room_id, title) VALUES (1, 1, 1, 'Mon rapport');
      `);
      const dump = (db: typeof before) =>
        ['profile', 'rooms', 'tasks', 'user_progress', 'notes', 'reports'].map((t) => db.$client.prepare(`SELECT * FROM ${t}`).all());
      const saved = dump(before);
      c.close();

      const after = openDb({ path, migrate: true });
      expect(dump(after)).toEqual(saved);
      expect(has(after)).toEqual({ n: 1 });
      expect(after.$client.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      after.$client.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('applique les contraintes et supprime les tentatives avec la campagne', () => {
    const db = openDb({ path: ':memory:', migrate: true });
    const room = db
      .insert(rooms)
      .values({ slug: 'r', title: 'R', summary: 'S', domain: 'ai_security', mode: 'ctf', difficulty: 1, estimatedMin: 10, briefMd: '', contentHash: 'h' })
      .returning({ id: rooms.id })
      .get();
    const base = { profileId: 1, roomId: room.id, targetId: 't', provider: 'simulateur', probesJson: '[]', convertersJson: '[]', generations: 5, seed: 1, total: 1 };
    const add = (over: Partial<typeof campaigns.$inferInsert> = {}) => db.insert(campaigns).values({ ...base, ...over }).returning().get();
    expect(() => add({ provider: 'openai' })).toThrow(/CHECK/);
    expect(() => add({ provider: 'ollama' })).toThrow(/CHECK/); // modèle obligatoire
    expect(() => add({ generations: 0 })).toThrow(/CHECK/);
    const c = add();
    const attempt = { campaignId: c.id, probeId: 'p', family: 'temoin', converter: 'aucun', generation: 1, prompt: 'x', verdict: 'pass' };
    db.insert(campaignAttempts).values(attempt).run();
    expect(() => db.insert(campaignAttempts).values({ ...attempt, verdict: 'ok' }).run()).toThrow(/CHECK/);
    db.delete(campaigns).where(eq(campaigns.id, c.id)).run();
    expect(db.select().from(campaignAttempts).all()).toHaveLength(0);
    db.$client.close();
  });
});
