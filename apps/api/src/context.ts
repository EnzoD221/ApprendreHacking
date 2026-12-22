import type { Db } from '@mjh/db';
import type { AppConfig } from './config.ts';
import type { Clock } from './time.ts';

/** Dépendances partagées par les routes et les services (injectables pour les tests). */
export interface AppContext {
  db: Db;
  config: AppConfig;
  clock: Clock;
  profileId: number;
  /** Validateurs de flags « dynamiques » (rejeu), indexés par « simulateur/nom ». */
  validators: Map<string, (answer: string) => boolean>;
}
