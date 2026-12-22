import { defineConfig, devices } from '@playwright/test';

/**
 * E2E du cockpit. Démarre l'API et le front sur une base dédiée (data/e2e.db), réinitialisée à chaque run.
 * Navigateur : Chromium de Playwright (`pnpm exec playwright install chromium`)
 * ou Chrome installé : PW_CHANNEL=chrome pnpm e2e
 * Le terminal est testé contre un faux moteur Docker (apps/api/src/test/fake-docker.ts, port 2399).
 */
const env = { NEXT_TELEMETRY_DISABLED: '1' };
const channel = process.env['PW_CHANNEL'];

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    ...(channel ? { channel } : {}),
  },
  webServer: [
    {
      // Faux moteur Docker : l'E2E du terminal ne dépend ni de Docker Desktop ni de l'image Kali.
      command: 'pnpm --filter @mjh/api fake-docker --port 2399',
      cwd: '../..',
      env,
      port: 2399,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'node -e "for (const s of [\'\',\'-wal\',\'-shm\']) require(\'fs\').rmSync(process.env.MJH_DB_PATH + s, { force: true })" && pnpm --filter @mjh/db migrate && pnpm --filter @mjh/content-sync sync && pnpm --filter @mjh/api start',
      cwd: '../..',
      env: { ...env, MJH_DB_PATH: 'data/e2e.db', MJH_DOCKER_HOST: 'tcp://127.0.0.1:2399', MJH_OLLAMA_URL: 'off' },
      url: 'http://127.0.0.1:4000/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm dev',
      env,
      url: 'http://127.0.0.1:3000/rooms',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
