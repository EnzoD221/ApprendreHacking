import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.ts';
import type { HttpTarget } from './http-target.ts';

/**
 * Un simulateur pédagogique : une cible ENTIÈREMENT en mémoire, sans réseau ni accès disque
 * (hors lecture de ses données dans content/). Aucune commande n'est exécutée sur l'hôte.
 */
export interface Simulator {
  id: string;
  roomSlug: string;
  /** Routes HTTP du simulateur, montées sous /sim/<id>/. */
  register(app: FastifyInstance, ctx: AppContext): void;
  /** Validateurs de flags dynamiques, clé = nom court (le registre préfixe avec l'id). */
  validators: Record<string, (answer: string) => boolean>;
  /** Cibles HTTP joignables via le proxy du cockpit (Phase 3). */
  httpTargets?: HttpTarget[];
}
