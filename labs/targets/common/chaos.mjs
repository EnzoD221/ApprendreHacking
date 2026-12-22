/**
 * Socle commun des cibles HTTP de la Phase 5 (Node seul, aucune dépendance).
 * MJH_CHAOS contient les perturbations actives, choisies par l'API parmi une liste fermée.
 */
export function activeChaos(env = process.env) {
  return new Set((env['MJH_CHAOS'] ?? '').split(',').filter(Boolean));
}

/**
 * Met un serveur en écoute. Si « unstable » est vrai, il disparaît périodiquement : le port est réellement
 * fermé (connexion refusée), comme un service redémarré en boucle par son superviseur.
 */
export async function serve(server, { port, host = '0.0.0.0', unstable = false, upMs = 25_000, downMs = 15_000, onRestart }) {
  let timer;
  let stopped = false;
  const listen = () =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        port = server.address().port; // conserve le port attribué quand 0 est demandé (tests)
        resolve();
      });
    });
  const goDown = () => {
    server.close();
    server.closeAllConnections();
    timer = setTimeout(async () => {
      if (stopped) return;
      await listen();
      onRestart?.();
      timer = setTimeout(goDown, upMs);
    }, downMs);
  };
  await listen();
  if (unstable) timer = setTimeout(goDown, upMs);
  return {
    port,
    close() {
      stopped = true;
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    },
  };
}

export function send(res, status, body, headers = {}) {
  const json = typeof body !== 'string';
  const text = json ? `${JSON.stringify(body, null, 2)}\n` : body;
  res.writeHead(status, {
    'content-type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(text);
}

/** Lit un corps JSON borné ; renvoie null s'il est absent, trop gros ou invalide. */
export async function readJson(req, max = 4096) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > max) return null;
  }
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/** Arrêt immédiat à la demande de Docker (sinon : 10 s d'attente avant SIGKILL). */
export function exitOnSignal() {
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));
}
