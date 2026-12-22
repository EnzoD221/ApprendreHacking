import { NORMALIZERS, type Normalizer } from '@mjh/shared';
import { hashFlag, newSalt } from '@mjh/shared/flags';

/**
 * Génère le bloc YAML d'un flag statique haché.
 * Usage : pnpm content:hash-flag "MJH{mon_flag}" [trim|trim_lower|none]
 */
const [value, modeArg = 'trim'] = process.argv.slice(2).filter((a) => a !== '--');
if (!value) {
  console.error('Usage : pnpm content:hash-flag "<valeur>" [trim|trim_lower|none]');
  process.exit(1);
}
if (!(NORMALIZERS as readonly string[]).includes(modeArg)) {
  console.error(`Normalisation inconnue « ${modeArg} » (attendu : ${NORMALIZERS.join(', ')})`);
  process.exit(1);
}
const mode = modeArg as Normalizer;
const salt = newSalt();
console.log(`- kind: static
  normalize: ${mode}
  salt: "${salt}"
  hash: "${hashFlag(value, salt, mode)}"`);
