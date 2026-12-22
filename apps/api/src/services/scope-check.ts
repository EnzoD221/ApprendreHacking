import type { Scope } from '@mjh/shared';

/**
 * Détection des sorties de scope dans une commande du terminal.
 * On extrait des entrées « hors scope » de la room les adresses IPv4, plages CIDR et noms d'hôte,
 * puis on cherche dans la commande une cible qui les touche (IP exacte, IP dans une plage interdite,
 * ou plage scannée qui CONTIENT une IP interdite, ex. « nmap 172.30.66.0/24 » quand .1 est hors scope).
 */

const IPV4 = String.raw`(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}`;
const IP_OR_CIDR = new RegExp(String.raw`(?<![\d.])(${IPV4})(?:/(3[0-2]|[12]?\d))?(?![\d.])`, 'g');
const HOSTNAME = /(?<![\w.-])((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*)(?![\w-])/gi;

interface Range {
  start: number;
  end: number;
  label: string;
}

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
}

function toRange(ip: string, bits: string | undefined): Range {
  const prefix = bits === undefined ? 32 : Number(bits);
  const size = 2 ** (32 - prefix);
  const start = Math.floor(ipToInt(ip) / size) * size;
  return { start, end: start + size - 1, label: bits === undefined ? ip : `${ip}/${prefix}` };
}

function extractRanges(text: string): Range[] {
  return [...text.matchAll(IP_OR_CIDR)].map((m) => toRange(m[1]!, m[2]));
}

function extractHostnames(text: string): string[] {
  return [...text.matchAll(HOSTNAME)]
    .map((m) => m[1]!.toLowerCase())
    .filter((h) => !/^[\d.]+$/.test(h) && !/\.(md|txt|log|yaml|sh|py|conf)$/.test(h));
}

export interface ScopeViolation {
  target: string;
  forbidden: string;
}

export function findScopeViolations(command: string, scope: Scope): ScopeViolation[] {
  const forbiddenRanges = scope.out.flatMap(extractRanges);
  const forbiddenHosts = new Set(scope.out.flatMap(extractHostnames));
  const violations: ScopeViolation[] = [];

  for (const target of extractRanges(command)) {
    const hit = forbiddenRanges.find((f) => target.start <= f.end && f.start <= target.end);
    if (hit) violations.push({ target: target.label, forbidden: hit.label });
  }
  for (const host of extractHostnames(command)) {
    if (forbiddenHosts.has(host)) violations.push({ target: host, forbidden: host });
  }
  return violations;
}
