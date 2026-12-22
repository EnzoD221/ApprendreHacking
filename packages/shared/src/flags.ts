import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Normalizer } from './domain.ts';

/**
 * Hachage des flags (module Node uniquement : importer via « @mjh/shared/flags »).
 * hash = sha256(salt + ':' + normalise(valeur)), en hexadécimal.
 */

export function normalizeAnswer(value: string, mode: Normalizer): string {
  const nfc = value.normalize('NFC');
  switch (mode) {
    case 'none':
      return nfc;
    case 'trim':
      return nfc.trim();
    case 'trim_lower':
      return nfc.trim().toLowerCase();
  }
}

export function newSalt(): string {
  return randomBytes(12).toString('hex');
}

export function hashFlag(value: string, salt: string, mode: Normalizer): string {
  return createHash('sha256')
    .update(`${salt}:${normalizeAnswer(value, mode)}`, 'utf8')
    .digest('hex');
}

/** Comparaison à temps constant de deux hash hexadécimaux. */
export function hashEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

export interface StoredFlag {
  kind: string;
  valueHash: string | null;
  salt: string | null;
  pattern: string | null;
  normalize: Normalizer;
}

export function matchesFlag(answer: string, flag: StoredFlag): boolean {
  if (flag.kind === 'static' && flag.valueHash && flag.salt) {
    return hashEquals(hashFlag(answer, flag.salt, flag.normalize), flag.valueHash);
  }
  if (flag.kind === 'regex' && flag.pattern) {
    const normalized = normalizeAnswer(answer, flag.normalize);
    if (normalized.length > 300) return false;
    return new RegExp(flag.pattern, 'u').test(normalized);
  }
  return false;
}
