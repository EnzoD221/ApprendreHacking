import { join } from 'node:path';
import { findRepoRoot } from '@mjh/db';
import { writeSocRoomData } from '../gen/soc-nuit-agitee.ts';

/**
 * Régénère les jeux de données déterministes des rooms (journaux SIEM, captures PCAP).
 * Usage : pnpm content:gen  (les fichiers produits sont versionnés ; relancer seulement après une modification du générateur)
 */
const contentDir = join(findRepoRoot(), 'content');
for (const f of writeSocRoomData(contentDir)) console.log(`✔ ${f}`);
