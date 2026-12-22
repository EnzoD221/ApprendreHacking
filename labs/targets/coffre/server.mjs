// ⚠ SPOILERS — cible « coffre.interne.lab » de la room « Derrière le bastion » (données fictives).
import { createServer } from 'node:http';
import { activeChaos, exitOnSignal, send, serve } from '../common/chaos.mjs';

export function createCoffre() {
  return createServer((req, res) => {
    switch (new URL(req.url, 'http://coffre.interne.lab').pathname) {
      case '/':
        return send(res, 200, 'Coffre documentaire interne. Inventaire : /inventaire\n');
      case '/inventaire':
        return send(res, 200, {
          vu_depuis: req.socket.remoteAddress?.replace('::ffff:', ''),
          documents: ['plan-de-reprise.pdf', 'contacts-astreinte.csv'],
          controle: 'MJH{le_bastion_est_un_passage_oblige}',
        });
      default:
        return send(res, 404, 'Document inconnu.\n');
    }
  });
}

if (import.meta.main) {
  exitOnSignal();
  await serve(createCoffre(), { port: 8200, unstable: activeChaos().has('unstable_service') });
}
