import { openDb } from '@mjh/db';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const db = openDb({ migrate: true });
const app = await buildApp({ db, config, logger: true });

const shutdown = async (signal: string): Promise<void> => {
  app.log.info(`${signal} reçu, arrêt propre`);
  await app.close();
  db.$client.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.host, port: config.port });
app.log.info(`API MonJeuHack sur http://${config.host}:${config.port} (fuseau ${config.timeZone})`);
