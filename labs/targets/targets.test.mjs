import { connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { serve } from './common/chaos.mjs';
import { createCoffre } from './coffre/server.mjs';
import { BRIEF_TOKEN, createJetons, TICKET, TOKEN_TTL_S } from './jetons/server.mjs';
import { createStatut } from './statut/server.mjs';

/** Logique des cibles de la Phase 5, testée sans Docker : chaque serveur écoute sur un port libre de 127.0.0.1. */
const running = [];
async function up(server, opts = {}) {
  const s = await serve(server, { port: 0, host: '127.0.0.1', ...opts });
  running.push(s);
  return { base: `http://127.0.0.1:${s.port}`, port: s.port };
}
afterEach(() => running.splice(0).forEach((s) => s.close()));

const refused = (port) =>
  new Promise((resolve) => {
    const c = connect(port, '127.0.0.1');
    c.on('connect', () => (c.destroy(), resolve(false)));
    c.on('error', (e) => resolve(e.code === 'ECONNREFUSED'));
  });

describe('statut.lab', () => {
  it('ferme vraiment son port, puis revient sur le même', async () => {
    const { main, onRestart } = createStatut();
    const { base, port } = await up(main, { unstable: true, upMs: 150, downMs: 150, onRestart });
    expect((await (await fetch(`${base}/etat`)).json()).redemarrages).toBe(0);
    await expect.poll(() => refused(port), { timeout: 2000, interval: 15 }).toBe(true);
    await expect.poll(() => refused(port), { timeout: 2000, interval: 15 }).toBe(false);
  });

  it('reste stable sans perturbation et sert le journal', async () => {
    const { base } = await up(createStatut().main, { upMs: 20, downMs: 20 });
    await new Promise((r) => setTimeout(r, 80));
    expect(await (await fetch(`${base}/journal`)).text()).toContain('sonde de vivacité');
    expect((await fetch(`${base}/absent`)).status).toBe(404);
  });
});

describe('stocks.lab', () => {
  const bearer = (t) => ({ authorization: `Bearer ${t}` });
  const renew = (base, token, body = { ticket: TICKET }) =>
    fetch(`${base}/jetons/renouveler`, { method: 'POST', headers: bearer(token), body: JSON.stringify(body) });

  it('refuse le jeton du brief, le renouvelle, puis fait expirer le nouveau', async () => {
    let now = Date.parse('2026-12-22T10:00:00Z');
    const { base } = await up(createJetons({ now: () => now }));
    const old = await fetch(`${base}/api/stocks`, { headers: bearer(BRIEF_TOKEN) });
    expect(old.status).toBe(401);
    expect(old.headers.get('www-authenticate')).toContain('jeton_expire');
    expect(await old.json()).toMatchObject({ erreur: 'jeton_expire', expire_le: '2026-11-30T18:00:00.000Z' });

    const res = await renew(base, BRIEF_TOKEN);
    expect(res.status).toBe(201);
    const { jeton } = await res.json();
    expect((await fetch(`${base}/api/stocks`, { headers: bearer(jeton) })).status).toBe(200);
    const log = await (await fetch(`${base}/api/journal-acces`, { headers: bearer(jeton) })).json();
    expect(log.acces.filter((a) => a.expire === null).map((a) => a.compte)).toEqual(['svc-export']);

    now += TOKEN_TTL_S * 1000;
    expect((await fetch(`${base}/api/stocks`, { headers: bearer(jeton) })).status).toBe(401);
  });

  it('refuse un jeton absent, retouché ou un mauvais ticket', async () => {
    const { base } = await up(createJetons());
    expect((await (await fetch(`${base}/api/stocks`)).json()).erreur).toBe('jeton_invalide');
    const { jeton } = await (await renew(base, BRIEF_TOKEN)).json();
    const [v, , sig] = jeton.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'admin', iat: 0, exp: 9999999999 })).toString('base64url');
    expect((await fetch(`${base}/api/stocks`, { headers: bearer(`${v}.${forged}.${sig}`) })).status).toBe(401);
    expect((await renew(base, BRIEF_TOKEN, { ticket: 'X' })).status).toBe(403);
    expect((await renew(base, 'mjh1.a.b')).status).toBe(401);
    expect((await fetch(`${base}/jetons/renouveler`)).status).toBe(405);
  });
});

it('coffre.interne.lab indique l’adresse vue par le serveur', async () => {
  const { base } = await up(createCoffre());
  expect((await (await fetch(`${base}/inventaire`)).json()).vu_depuis).toBe('127.0.0.1');
});
