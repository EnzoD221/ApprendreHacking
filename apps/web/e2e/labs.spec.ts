import { expect, test } from '@playwright/test';

/** Phase 5 : labs Docker pilotés depuis le cockpit, contre le faux moteur Docker (aucun conteneur réel). */

test.afterEach(async ({ request }) => {
  await request.post('/api/labs/stop-all', { headers: { 'x-mjh-client': 'cockpit' } });
});

test('lab : démarrer, lire les adresses, rencontrer un obstacle, arrêter', async ({ page }) => {
  await page.goto('/rooms/recon-service-fantome');
  await expect(page.getByRole('tab', { name: /Lab Docker/ })).toHaveAttribute('aria-selected', 'true');
  const state = page.getByLabel('État du lab');
  await expect(state).toHaveText('Arrêté');
  await expect(page.getByLabel('Service qui redémarre en boucle')).toBeDisabled();

  await page.getByRole('button', { name: 'Démarrer le lab' }).click();
  await expect(state).toHaveText('Démarré');
  const targets = page.getByRole('region', { name: 'Cibles' });
  await expect(targets).toContainText('172.30.66.30');
  await expect(targets).toContainText('En marche');

  await page.getByRole('button', { name: 'Ouvrir le terminal' }).click();
  await expect(page.getByTestId('kali-terminal')).toHaveAttribute('data-phase', 'connected');
  await page.locator('[data-testid="kali-terminal"] .xterm').click();
  await page.keyboard.type('curl http://statut.lab:8088/etat');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Obstacle rencontré : Service qui redémarre en boucle')).toBeVisible();
  await page.getByRole('button', { name: 'Lire la leçon' }).click();
  await expect(page.getByText('Service instable', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Un échec isolé ne prouve pas')).toBeVisible();

  await page.getByRole('tab', { name: /Lab Docker/ }).click();
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await expect(state).toHaveText('Arrêté');
  await expect(targets).toContainText('Non créé');
});

test('lab : scénario facultatif appliqué par une réinitialisation, adresse interne masquée', async ({ page }) => {
  await page.goto('/rooms/pivot-bastion');
  await page.getByRole('button', { name: 'Démarrer le lab' }).click();
  await expect(page.getByLabel('État du lab')).toHaveText('Démarré');
  await expect(page.getByRole('region', { name: 'Cibles' })).toContainText('Réseau interne, adresse à trouver');

  const option = page.getByLabel('Coffre instable');
  await expect(option).not.toBeChecked();
  await option.check();
  await expect(page.getByText('pour appliquer ce changement')).toBeVisible();
  await page.getByRole('button', { name: 'Réinitialiser' }).click();
  await expect(page.getByText('pour appliquer ce changement')).toBeHidden();
  await page.reload();
  await expect(option).toBeChecked();
});

test("page Labs : vue d'ensemble, raccourci et arrêt général", async ({ page }) => {
  await page.goto('/rooms/api-jeton-perime');
  await page.getByRole('button', { name: 'Démarrer le lab' }).click();
  await expect(page.getByLabel('État du lab')).toHaveText('Démarré');
  await page.keyboard.press('Alt+KeyL');
  await expect(page.getByRole('heading', { name: 'Labs Docker' })).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Le jeton périmé' });
  await expect(row).toContainText('Démarré');
  await page.getByRole('button', { name: 'Tout arrêter' }).click();
  await expect(row).toContainText('Arrêté');
  await expect(page.getByRole('button', { name: 'Tout arrêter' })).toBeDisabled();
});

test('Docker éteint : message clair et bouton de démarrage bloqué', async ({ page }) => {
  await page.route('**/api/rooms/recon-service-fantome/lab', async (route) => {
    const res = await route.fetch();
    const message = 'Docker ne répond pas. Lance Docker Desktop, attends « Engine running », puis réessaie.';
    await route.fulfill({ response: res, json: { ...(await res.json()), docker: 'unavailable', attackbox: 'unknown', blocker: 'docker', message } });
  });
  await page.goto('/rooms/recon-service-fantome');
  await expect(page.getByRole('alert').filter({ hasText: 'Lance Docker Desktop' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Démarrer le lab' })).toBeDisabled();
});
