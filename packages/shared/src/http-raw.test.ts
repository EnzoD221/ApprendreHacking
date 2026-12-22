import { describe, expect, it } from 'vitest';
import {
  RawHttpError,
  expandIntruder,
  getHeader,
  numberPayloads,
  parseCookieHeader,
  parseFormBody,
  parseRawRequest,
  serializeRawRequest,
  setHeader,
  withContentLength,
} from './http-raw.ts';

describe('requêtes HTTP brutes', () => {
  const raw =
    'POST /login?next=%2F HTTP/1.1\r\nHost: shop.lab\r\nCookie: a=1; session=xyz\r\nX-Dup: 1\r\nX-Dup: 2\r\n\r\nemail=a%40b.lab&password=p+w';

  it('analyse et resérialise (CRLF toléré, doublons conservés, cible non décodée)', () => {
    const r = parseRawRequest(raw);
    expect(r).toMatchObject({ method: 'POST', target: '/login?next=%2F', version: 'HTTP/1.1' });
    expect(r.headers.filter(([k]) => k === 'X-Dup')).toHaveLength(2);
    expect(getHeader(r.headers, 'host')).toBe('shop.lab');
    expect(parseRawRequest(serializeRawRequest(r))).toEqual(r);
  });

  it('cookies, formulaires et Content-Length', () => {
    const r = parseRawRequest(raw);
    expect(parseCookieHeader(getHeader(r.headers, 'cookie'))).toEqual({ a: '1', session: 'xyz' });
    expect(parseFormBody(r.body)).toEqual({ email: 'a@b.lab', password: 'p w' });
    const withLen = withContentLength({ ...r, body: 'é' });
    expect(getHeader(withLen.headers, 'content-length')).toBe('2'); // octets UTF-8
    expect(getHeader(setHeader(r.headers, 'HOST', 'x.lab'), 'Host')).toBe('x.lab');
  });

  it('refuse les requêtes mal formées', () => {
    expect(() => parseRawRequest('')).toThrow(RawHttpError);
    expect(() => parseRawRequest('get / HTTP/1.1')).toThrow(/Méthode/);
    expect(() => parseRawRequest('GET / HTTP/9.x')).toThrow(/Version/);
    expect(() => parseRawRequest('GET / HTTP/1.1\nPas un en-tête')).toThrow(/En-tête/);
    expect(() => parseRawRequest('GET / HTTP/1.1\nBad Name: x')).toThrow(/Nom d'en-tête/);
  });
});

describe('Intruder', () => {
  const tpl = 'GET /orders/§1§?sort=§asc§ HTTP/1.1\nHost: shop.lab\n\n';

  it('sniper : une position à la fois, les autres gardent leur valeur', () => {
    const a = expandIntruder(tpl, ['7', '8'], 'sniper');
    expect(a.map((x) => [x.position, x.request.split('\n')[0]])).toEqual([
      [0, 'GET /orders/7?sort=asc HTTP/1.1'],
      [0, 'GET /orders/8?sort=asc HTTP/1.1'],
      [1, 'GET /orders/1?sort=7 HTTP/1.1'],
      [1, 'GET /orders/1?sort=8 HTTP/1.1'],
    ]);
  });

  it('bélier : la même charge partout', () => {
    expect(expandIntruder(tpl, ['x'], 'battering_ram')[0]!.request.split('\n')[0]).toBe(
      'GET /orders/x?sort=x HTTP/1.1',
    );
  });

  it('erreurs de gabarit et charges numériques', () => {
    expect(() => expandIntruder('GET /§1 HTTP/1.1', ['a'], 'sniper')).toThrow(/non appariés/);
    expect(() => expandIntruder('GET / HTTP/1.1', ['a'], 'sniper')).toThrow(/Aucune position/);
    expect(numberPayloads(8, 10, 1, 3)).toEqual(['008', '009', '010']);
    expect(numberPayloads(10, 4, 3)).toEqual(['10', '7', '4']);
    expect(() => numberPayloads(1, 5, 0)).toThrow(RawHttpError);
  });
});
