import type { LabScenarioSpec, LabSpec } from '@mjh/shared';
import { programOf } from './command-marker.ts';

/**
 * Reconnaît, dans une commande du terminal, un obstacle voulu par le lab. Fonction pure :
 * elle ne regarde que la commande, son code de retour et la sortie affichée depuis la commande précédente.
 */
export interface LabCommand {
  command: string;
  exitCode: number | null;
  output: string;
}

/** Codes de retour « connexion impossible » (7 = refusée ou sans route, 28 = délai, 52/56 = coupée). */
const CONNECT_FAILURES: Record<string, number[]> = { curl: [7, 28, 52, 56], wget: [4], nc: [1], ncat: [1] };
const UNREACHABLE: Record<string, number[]> = { curl: [6, 7, 28], wget: [4], ping: [1, 2] };

const mentions = (command: string, value: string) =>
  new RegExp(`(?<![\\w.-])${value.replace(/[.]/g, '\\.')}(?![\\w-]|\\.\\w)`, 'i').test(command);

export function detectObstacle(cmd: LabCommand, lab: LabSpec, active: ReadonlySet<string>): LabScenarioSpec | null {
  const program = programOf(cmd.command);
  const failedWith = (table: Record<string, number[]>) => cmd.exitCode !== null && (table[program]?.includes(cmd.exitCode) ?? false);

  for (const sc of lab.scenarios) {
    if (!active.has(sc.id)) continue;
    if (sc.kind === 'expired_credential') {
      if (sc.signal && cmd.output.includes(sc.signal)) return sc;
      continue;
    }
    const service = lab.services.find((s) => s.name === sc.service);
    if (!service) continue;
    const targeted = [service.hostname, service.ip, service.internal_ip].some((t) => t && mentions(cmd.command, t));
    if (!targeted) continue;
    if (sc.kind === 'pivot_required' && (program === 'nmap' || failedWith(UNREACHABLE))) return sc;
    if (sc.kind === 'unstable_service' && sc.port && mentions(cmd.command.replace(/:/g, ' '), String(sc.port)) && failedWith(CONNECT_FAILURES)) return sc;
  }
  return null;
}
