import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { getHeader, parseCookieHeader, parseFormBody, type RawHttpRequest } from '@mjh/shared';
import {
  esc,
  httpResponse,
  jsonResponse,
  type HttpTarget,
  type TargetResponse,
} from './http-target.ts';
import type { Simulator } from './types.ts';

/**
 * Simulateur « ShopLite » (room web-api-shoplite) : petite boutique en ligne avec une API REST.
 *
 * Failles pédagogiques (toutes simulées en mémoire) :
 * - BOLA / IDOR (OWASP API1:2023, CWE-639) : /api/v1/orders/{id} ne vérifie pas que la commande
 *   appartient à l'utilisateur connecté ;
 * - confiance dans le prix envoyé par le client (CWE-602) : /checkout recalcule le total à partir
 *   du champ caché unit_price.
 */

export const SHOP_ROOM_SLUG = 'web-api-shoplite';

const shopSchema = z.object({
  host: z.string(),
  products: z.array(z.object({ id: z.number().int(), name: z.string(), price: z.number() })),
  demo_user: z.object({
    id: z.number().int(),
    name: z.string(),
    email: z.string(),
    password: z.string(),
  }),
  customers: z.array(
    z.object({ id: z.number().int(), name: z.string(), email: z.string(), city: z.string() }),
  ),
  orders: z.object({
    first_id: z.number().int(),
    last_id: z.number().int(),
    demo_order: z.number().int(),
    neighbour_order: z.object({ id: z.number().int(), customer_id: z.number().int() }),
    fraud_order: z.object({
      id: z.number().int(),
      customer_id: z.number().int(),
      internal_note: z.string(),
    }),
  }),
  price_tampering_proof: z.string(),
});
export type ShopData = z.infer<typeof shopSchema>;

export function loadShopData(contentDir: string): ShopData {
  return shopSchema.parse(
    parseYaml(readFileSync(join(contentDir, 'rooms', SHOP_ROOM_SLUG, 'sim', 'shop.yaml'), 'utf8')),
  );
}

interface Order {
  id: number;
  customer: { id: number; name: string; email: string };
  shipping_city: string;
  items: { product_id: number; name: string; qty: number; unit_price: number }[];
  total: number;
  status: string;
  created_at: string;
  internal_note?: string;
}

/** Pseudo-aléa déterministe (les mêmes commandes à chaque démarrage). */
function rand(seed: string): number {
  return createHash('sha256').update(seed).digest().readUInt32BE(0) / 0xffffffff;
}

const STATUSES = ['delivered', 'delivered', 'delivered', 'shipped', 'processing', 'cancelled'];
const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildOrders(data: ShopData): Map<number, Order> {
  const orders = new Map<number, Order>();
  const special = new Set([
    data.orders.demo_order,
    data.orders.neighbour_order.id,
    data.orders.fraud_order.id,
  ]);
  for (let id = data.orders.first_id; id <= data.orders.last_id; id++) {
    if (!special.has(id) && rand(`exists:${id}`) > 0.68) continue; // trous réalistes dans la numérotation
    let customer: { id: number; name: string; email: string; city: string };
    if (id === data.orders.demo_order) customer = { ...data.demo_user, city: 'Paris' };
    else {
      const wanted =
        id === data.orders.neighbour_order.id
          ? data.orders.neighbour_order.customer_id
          : id === data.orders.fraud_order.id
            ? data.orders.fraud_order.customer_id
            : null;
      customer =
        (wanted !== null ? data.customers.find((c) => c.id === wanted) : undefined) ??
        data.customers[Math.floor(rand(`cust:${id}`) * data.customers.length)]!;
    }
    // La commande frauduleuse porte toujours 2 articles + une note : c'est la réponse la plus longue.
    const n = id === data.orders.fraud_order.id ? 2 : 1 + Math.floor(rand(`n:${id}`) * 2);
    const items = Array.from({ length: n }, (_, i) => {
      const p = data.products[Math.floor(rand(`p:${id}:${i}`) * data.products.length)]!;
      return {
        product_id: p.id,
        name: p.name,
        qty: 1 + Math.floor(rand(`q:${id}:${i}`) * 2),
        unit_price: p.price,
      };
    });
    const day =
      1 +
      Math.floor(
        ((id - data.orders.first_id) / (data.orders.last_id - data.orders.first_id + 1)) * 27,
      );
    const order: Order = {
      id,
      customer: { id: customer.id, name: customer.name, email: customer.email },
      shipping_city: customer.city,
      items,
      total: round2(items.reduce((a, it) => a + it.qty * it.unit_price, 0)),
      status:
        id === data.orders.demo_order
          ? 'shipped'
          : STATUSES[Math.floor(rand(`s:${id}`) * STATUSES.length)]!,
      created_at: `2026-11-${String(day).padStart(2, '0')}T${String(8 + (id % 12)).padStart(2, '0')}:${String((id * 7) % 60).padStart(2, '0')}:00Z`,
    };
    if (id === data.orders.fraud_order.id) {
      order.status = 'fraud_review';
      order.internal_note = data.orders.fraud_order.internal_note;
    }
    orders.set(id, order);
  }
  return orders;
}

const BASE_HEADERS: [string, string][] = [
  ['Server', 'nginx/1.26.1'],
  ['X-Powered-By', 'Express'],
  ['X-Request-Id', ''],
];

function page(title: string, body: string, user: string | null): string {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>${esc(title)} — ShopLite</title></head>
<body>
<header><a href="/">ShopLite</a> · ${user ? `<a href="/account">Mon compte (${esc(user)})</a> · <a href="/logout">Déconnexion</a>` : '<a href="/login">Connexion</a>'}</header>
<main>
<h1>${esc(title)}</h1>
${body}
</main>
<footer>ShopLite 3.2 — boutique de démonstration (données fictives)</footer>
</body></html>`;
}

export function sessionToken(email: string): string {
  return `sl_${createHash('sha256').update(`shoplite-session|${email}`).digest('hex').slice(0, 32)}`;
}

function eur(n: number): string {
  return `${n.toFixed(2).replace('.', ',')} €`;
}

export function createShopTarget(data: ShopData): HttpTarget {
  const orders = buildOrders(data);
  const demoToken = sessionToken(data.demo_user.email);
  let nextOrderId = data.orders.last_id + 1;

  const withBase = (r: TargetResponse, reqId: string): TargetResponse => ({
    ...r,
    headers: [
      ...BASE_HEADERS.map(([k, v]): [string, string] => [k, k === 'X-Request-Id' ? reqId : v]),
      ...r.headers,
    ],
  });

  const handle = (req: RawHttpRequest): TargetResponse => {
    const cookies = parseCookieHeader(getHeader(req.headers, 'cookie'));
    const loggedIn = cookies['session'] === demoToken;
    const user = loggedIn ? data.demo_user.name : null;
    const path = req.target.split('?', 1)[0] || '/';
    const method = req.method;

    if (path === '/' && (method === 'GET' || method === 'HEAD')) {
      const list = data.products
        .map((p) => `<li><a href="/product/${p.id}">${esc(p.name)}</a> — ${eur(p.price)}</li>`)
        .join('\n');
      return httpResponse(200, page('Catalogue', `<ul>\n${list}\n</ul>`, user));
    }
    if (path === '/robots.txt')
      return httpResponse(200, 'User-agent: *\nDisallow: /admin/\n', [
        ['Content-Type', 'text/plain'],
      ]);
    if (path === '/login' && method === 'GET') {
      return httpResponse(
        200,
        page(
          'Connexion',
          `<p>Compte de démonstration : ${esc(data.demo_user.email)}</p>
<form method="POST" action="/login">
  <label>E-mail <input name="email" type="email" value=""></label>
  <label>Mot de passe <input name="password" type="password" value=""></label>
  <button type="submit">Se connecter</button>
</form>`,
          null,
        ),
      );
    }
    if (path === '/login' && method === 'POST') {
      const form = parseFormBody(req.body);
      if (form['email'] === data.demo_user.email && form['password'] === data.demo_user.password) {
        return httpResponse(302, '', [
          ['Location', '/account'],
          ['Set-Cookie', `session=${demoToken}; Path=/; HttpOnly; Secure; SameSite=Lax`],
        ]);
      }
      return httpResponse(
        200,
        page(
          'Connexion',
          '<p role="alert">Identifiants invalides.</p><p><a href="/login">Réessayer</a></p>',
          null,
        ),
      );
    }
    if (path === '/logout') {
      return httpResponse(302, '', [
        ['Location', '/'],
        ['Set-Cookie', 'session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'],
      ]);
    }
    if (path === '/account') {
      if (!loggedIn) return httpResponse(302, '', [['Location', '/login']]);
      return httpResponse(
        200,
        page(
          'Mon compte',
          `<p>Bonjour ${esc(data.demo_user.name)} !</p>
<ul>
  <li><a href="/api/v1/me">Mon profil (API)</a></li>
  <li><a href="/api/v1/orders/${data.orders.demo_order}">Ma dernière commande n°${data.orders.demo_order} (API)</a></li>
  <li><a href="/">Continuer mes achats</a></li>
</ul>`,
          user,
        ),
      );
    }
    const product = /^\/product\/(\d+)$/.exec(path);
    if (product && method === 'GET') {
      const p = data.products.find((x) => x.id === Number(product[1]));
      if (!p) return httpResponse(404, page('Produit introuvable', '', user));
      return httpResponse(
        200,
        page(
          p.name,
          `<p>Prix : ${eur(p.price)}</p>
<form method="POST" action="/checkout">
  <input type="hidden" name="product_id" value="${p.id}">
  <input type="hidden" name="unit_price" value="${p.price.toFixed(2)}">
  <label>Quantité <input name="qty" type="number" value="1"></label>
  <button type="submit">Acheter maintenant</button>
</form>`,
          user,
        ),
      );
    }
    if (path === '/checkout' && method === 'POST') {
      if (!loggedIn) return httpResponse(302, '', [['Location', '/login']]);
      const form = parseFormBody(req.body);
      const p = data.products.find((x) => x.id === Number(form['product_id']));
      const qty = Number(form['qty'] ?? '1');
      const unit = Number((form['unit_price'] ?? '').replace(',', '.'));
      if (!p || !Number.isInteger(qty) || qty < 1 || qty > 10)
        return httpResponse(
          400,
          page('Commande refusée', '<p>Produit ou quantité invalide.</p>', user),
        );
      if (!Number.isFinite(unit) || unit <= 0)
        return httpResponse(400, page('Commande refusée', '<p>Prix invalide.</p>', user));
      const total = round2(unit * qty);
      const id = nextOrderId++;
      const tampered = Math.abs(unit - p.price) > 0.001;
      const proof = tampered
        ? `<p><strong>Note de l'environnement d'entraînement :</strong> le serveur a facturé le prix envoyé par le navigateur (${eur(unit)} au lieu de ${eur(p.price)}). Preuve : ${esc(data.price_tampering_proof)}</p>`
        : '';
      return httpResponse(
        201,
        page(
          'Commande confirmée',
          `<p>Commande n°${id} : ${qty} × ${esc(p.name)}.</p><p>Total débité : ${eur(total)}</p>${proof}`,
          user,
        ),
      );
    }
    if (path.startsWith('/api/')) {
      if (!loggedIn)
        return jsonResponse(401, {
          error: 'authentication_required',
          message: 'Session absente ou expirée',
        });
      if (path === '/api/v1/me') {
        return jsonResponse(200, {
          id: data.demo_user.id,
          name: data.demo_user.name,
          email: data.demo_user.email,
          role: 'customer',
        });
      }
      if (path === '/api/v1/orders') {
        return jsonResponse(200, {
          orders: [...orders.values()]
            .filter((o) => o.customer.id === data.demo_user.id)
            .map((o) => ({ id: o.id, status: o.status, total: o.total })),
        });
      }
      const m = /^\/api\/v1\/orders\/([^/]+)$/.exec(path);
      if (m) {
        if (method !== 'GET')
          return jsonResponse(405, { error: 'method_not_allowed' }, [['Allow', 'GET']]);
        const id = Number(m[1]);
        if (!Number.isInteger(id))
          return jsonResponse(400, {
            error: 'invalid_id',
            message: "L'identifiant doit être un entier",
          });
        // ⚠ Faille volontaire (BOLA/IDOR) : aucune vérification du propriétaire de la commande.
        const order = orders.get(id);
        if (!order)
          return jsonResponse(404, { error: 'not_found', message: `Commande ${id} introuvable` });
        return jsonResponse(200, order);
      }
      return jsonResponse(404, { error: 'not_found' });
    }
    if (path.startsWith('/admin'))
      return httpResponse(403, page('Accès refusé', '<p>Réservé au réseau interne.</p>', user));
    return httpResponse(404, page('Page introuvable', '', user));
  };

  let counter = 0;
  return {
    host: data.host,
    label: 'ShopLite (boutique et API)',
    baseUrl: `https://${data.host}`,
    startPath: '/',
    roomSlug: SHOP_ROOM_SLUG,
    handle(req) {
      counter++;
      const reqId = createHash('sha1').update(`req:${counter}`).digest('hex').slice(0, 12);
      const r = handle(req);
      return { response: withBase(req.method === 'HEAD' ? { ...r, body: '' } : r, reqId) };
    },
  };
}

export function createShopSimulator(contentDir: string): Simulator {
  const data = loadShopData(contentDir);
  const target = createShopTarget(data);
  return {
    id: 'shop-api',
    roomSlug: SHOP_ROOM_SLUG,
    httpTargets: [target],
    validators: {},
    register() {
      /* Pas de route dédiée : ShopLite n'est joignable qu'à travers le proxy du cockpit. */
    },
  };
}
