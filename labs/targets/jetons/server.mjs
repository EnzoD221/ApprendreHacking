// ⚠ SPOILERS — cible « stocks.lab » de la room « Le jeton périmé » (données fictives).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { activeChaos, exitOnSignal, readJson, send, serve } from '../common/chaos.mjs';

/** Durée de vie d'un jeton renouvelé, en secondes. */
export const TOKEN_TTL_S = 120;
export const TICKET = 'AUD-2026-131';

const b64 = (value) => Buffer.from(value).toString('base64url');

/** Jeton remis dans le brief : émis le 31/10/2026, expiré le 30/11/2026 à 18:00 UTC. */
const BRIEF_PAYLOAD = { sub: 'audit-nordlys', scope: 'stocks:lecture', iat: 1793469600, exp: 1796061600 };
export const BRIEF_TOKEN = `mjh1.${b64(JSON.stringify(BRIEF_PAYLOAD))}.jeton-remis-avec-le-ticket`;

const DOC = `API Stocks de Nordlys (lecture seule)

GET  /api/stocks             inventaire            jeton requis
GET  /api/journal-acces      derniers accès        jeton requis
POST /jetons/renouveler      nouveau jeton         ancien jeton requis, même expiré

Présenter un jeton :   Authorization: Bearer <JETON>
Format d'un jeton :    mjh1.<contenu JSON en Base64 URL>.<signature>
Renouveler un jeton :  corps JSON {"ticket": "<numéro du ticket d'audit>"}
`;

export function createJetons({ now = Date.now } = {}) {
  // Clé propre à chaque démarrage : réinitialiser le lab invalide les jetons déjà émis.
  const key = randomBytes(32);
  const sign = (payload) => createHmac('sha256', key).update(payload).digest('base64url');

  function issue(sub) {
    const iat = Math.floor(now() / 1000);
    const payload = b64(JSON.stringify({ sub, scope: 'stocks:lecture', iat, exp: iat + TOKEN_TTL_S }));
    return `mjh1.${payload}.${sign(payload)}`;
  }

  /** Renvoie { claims } (signature valide) ou null. L'expiration est contrôlée par l'appelant. */
  function verify(header) {
    const token = /^Bearer (\S+)$/.exec(header ?? '')?.[1];
    if (!token) return null;
    if (token === BRIEF_TOKEN) return { claims: BRIEF_PAYLOAD };
    const [version, payload, signature] = token.split('.');
    if (version !== 'mjh1' || !payload || !signature) return null;
    const expected = Buffer.from(sign(payload));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { claims: JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) };
  }

  const refuse = (res, code, message, extra = {}) =>
    send(res, 401, { erreur: code, message, ...extra }, { 'www-authenticate': `Bearer realm="stocks", error="invalid_token", error_description="${code}"` });

  return createServer(async (req, res) => {
    const path = new URL(req.url, 'http://stocks.lab').pathname;
    if (path === '/') return send(res, 200, 'API Stocks de Nordlys. Documentation : /documentation\n');
    if (path === '/documentation') return send(res, 200, DOC);

    const auth = verify(req.headers.authorization);
    if (path === '/jetons/renouveler') {
      if (req.method !== 'POST') return send(res, 405, { erreur: 'methode_refusee', message: 'Utilise POST.' }, { allow: 'POST' });
      if (!auth) return refuse(res, 'jeton_invalide', "Présente l'ancien jeton, même expiré.");
      const body = await readJson(req);
      if (body?.ticket !== TICKET) return send(res, 403, { erreur: 'ticket_inconnu', message: "Numéro de ticket d'audit attendu dans le corps JSON." });
      return send(res, 201, { jeton: issue(auth.claims.sub), valide_s: TOKEN_TTL_S });
    }
    if (path !== '/api/stocks' && path !== '/api/journal-acces') return send(res, 404, { erreur: 'inconnu' });
    if (!auth) return refuse(res, 'jeton_invalide', 'Jeton absent ou signature incorrecte.');
    if (auth.claims.exp * 1000 <= now()) {
      return refuse(res, 'jeton_expire', "Le jeton n'est plus valide.", { expire_le: new Date(auth.claims.exp * 1000).toISOString() });
    }
    if (path === '/api/stocks') {
      return send(res, 200, {
        entrepot: 'Lyon-2',
        articles: [
          { ref: 'NL-118', stock: 42 },
          { ref: 'NL-204', stock: 0 },
        ],
        controle: 'MJH{un_acces_expire_se_renouvelle}',
      });
    }
    return send(res, 200, {
      acces: [
        { compte: 'audit-nordlys', emis: '2026-10-31', expire: '2026-11-30' },
        { compte: 'svc-inventaire', emis: '2026-12-20', expire: '2026-12-21' },
        { compte: 'svc-export', emis: '2023-02-14', expire: null, remarque: 'prestataire parti en 2024' },
        { compte: 'svc-etiquettes', emis: '2026-12-20', expire: '2026-12-21' },
      ],
    });
  });
}

if (import.meta.main) {
  exitOnSignal();
  await serve(createJetons(), { port: 8090, unstable: activeChaos().has('unstable_service') });
}
