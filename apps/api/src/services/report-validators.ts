import { tryScoreCvss4 } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { roomFindings } from './reports.ts';

/**
 * Validateurs « dynamiques » adossés au générateur de rapports : la réponse n'est acceptée que si
 * le rapport de la room contient réellement le finding attendu (« pas de preuve, pas de point »).
 */
export function reportValidators(ctx: AppContext): Record<string, (answer: string) => boolean> {
  return {
    'report/sqli-documentee': (answer) => {
      const cvss = tryScoreCvss4(answer);
      if (!cvss) return false;
      return roomFindings(ctx, 'sast-revue-express').some(
        (f) =>
          f.cwe === 'CWE-89' &&
          f.cvssVector === cvss.vector &&
          f.cvssScore >= 8.5 &&
          f.stepsMd.trim() !== '' &&
          f.remediationMd.trim() !== '',
      );
    },
  };
}
