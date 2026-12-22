import type { Simulator } from './types.ts';
import { createRagHelpBotSimulator } from './rag-helpbot.ts';
import { createShopSimulator } from './shop-api.ts';
import { createWebWafSimulator } from './web-waf.ts';

export function createSimulators(contentDir: string): Simulator[] {
  return [createWebWafSimulator(contentDir), createRagHelpBotSimulator(contentDir), createShopSimulator(contentDir)];
}

/** Aplatit les validateurs dynamiques : « web-waf/poc-secrets » → fonction. */
export function collectValidators(sims: Simulator[]): Map<string, (answer: string) => boolean> {
  const map = new Map<string, (answer: string) => boolean>();
  for (const sim of sims) {
    for (const [name, fn] of Object.entries(sim.validators)) map.set(`${sim.id}/${name}`, fn);
  }
  return map;
}
