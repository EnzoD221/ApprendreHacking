// ⚠ SPOILERS — cible « statut.lab » de la room « Le service fantôme » (données fictives).
import { createServer } from 'node:http';
import { activeChaos, exitOnSignal, send, serve } from '../common/chaos.mjs';

export const UP_MS = 25_000;
export const DOWN_MS = 15_000;

const JOURNAL = `Journal du superviseur, service « statut » (extrait)
09:12:01 INFO  service démarré, port 8088
09:12:20 WARN  /etat a répondu en 1,4 s (sauvegarde en cours sur le même disque)
09:12:21 WARN  sonde de vivacité : délai de 1 s dépassé (3e échec consécutif)
09:12:26 ERROR sonde de vivacité en échec : arrêt du service demandé par le superviseur
09:12:26 INFO  attente avant redémarrage
09:12:41 INFO  service démarré, port 8088
09:12:41 INFO  mémoire : 41 Mio sur 128 Mio, aucun arrêt pour manque de mémoire
`;

export function createStatut() {
  let restarts = 0;
  const main = createServer((req, res) => {
    switch (new URL(req.url, 'http://statut.lab').pathname) {
      case '/':
        return send(res, 200, 'Statut des services Nordlys. Pages : /etat, /journal, /incident\n');
      case '/etat':
        return send(res, 200, { service: 'statut', etat: 'en ligne', redemarrages: restarts });
      case '/journal':
        return send(res, 200, JOURNAL);
      case '/incident':
        return send(res, 200, 'Fiche INC-2207 : le service redémarre en boucle.\nCode de constat : MJH{un_scan_n_est_pas_une_preuve}\n');
      default:
        return send(res, 404, 'Page inconnue.\n');
    }
  });
  // Ancienne page de maintenance, toujours en ligne : la fausse piste de la room.
  const legacy = createServer((_req, res) =>
    send(res, 503, 'Service arrêté définitivement. (page générée le 04/03/2024)\n', { server: 'maintenance-page/0.9' }),
  );
  return { main, legacy, onRestart: () => restarts++ };
}

if (import.meta.main) {
  exitOnSignal();
  const { main, legacy, onRestart } = createStatut();
  await serve(main, { port: 8088, unstable: activeChaos().has('unstable_service'), upMs: UP_MS, downMs: DOWN_MS, onRestart });
  await serve(legacy, { port: 8081 });
}
