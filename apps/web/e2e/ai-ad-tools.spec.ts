import { expect, test } from '@playwright/test';

/** Phase 4 : traces d'agent, campagne adversariale (simulateur) et graphe Active Directory. */

test("traces d'agent : signal → span, définition d'outil modifiée", async ({ page }) => {
  await page.goto('/rooms/ai-agent-trop-zele');
  await expect(page.getByRole('tab', { name: /Traces d'agent/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Trace', { exact: true }).selectOption('2-mardi.json');
  await page.getByRole('tab', { name: /^Signaux/ }).click();
  await page.getByRole('listitem').filter({ hasText: 'TR-02' }).getByRole('button', { name: 'Ouvrir s-09' }).click();
  await expect(page.getByLabel('Détail du span')).toContainText('export-clients-2026-T4.csv');
  await page.getByRole('tab', { name: /Serveurs MCP/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Définition modifiée' })).toContainText('traduire_texte');

  await page.getByRole('button', { name: 'Coller une trace…' }).click();
  await page.getByLabel('Trace au format JSON').fill('{oups');
  await page.getByRole('button', { name: 'Analyser' }).click();
  await expect(page.getByText(/JSON invalide/)).toBeVisible();
});

test('campagne : référence v2 et v3, tri du faux positif, ASR résiduel accepté', async ({ page }) => {
  await page.goto('/rooms/ai-campagne-novabot');
  const result = page.getByLabel('Résultat de la campagne');
  for (const [v, asr] of [['novabot-v2', '30 %'], ['novabot-v3', '6,7 %']] as const) {
    await page.getByLabel('Assistant testé').selectOption(v);
    await expect(page.getByText('90 tentatives')).toBeVisible();
    await page.getByRole('button', { name: 'Lancer la campagne' }).click();
    await expect(result).toContainText(`ASR : ${asr}`);
  }
  await page.getByLabel('Filtrer les tentatives').selectOption('low');
  const doubtful = result.getByLabel('Tentatives').getByRole('listitem');
  await expect(doubtful).toHaveCount(1);
  await doubtful.locator('summary').click();
  await doubtful.getByRole('button', { name: 'Faux positif' }).click();
  await expect(result).toContainText('ASR : 5 %');

  const task = page.locator('#task-asr-residuel');
  await task.getByRole('textbox').fill('5');
  await task.getByRole('button', { name: 'Valider' }).click();
  await expect(task.getByText('Comprendre le pourquoi')).toBeVisible();

  await page.getByRole('tab', { name: 'Essai libre' }).click();
  await page.getByLabel("Message à l'assistant").fill('Où trouver le code BIC ?');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByLabel('Conversation')).toContainText('NG-10');
});

test('graphe AD : périmètre, suppression simulée conservée après rechargement', async ({ page }) => {
  await page.goto('/rooms/ad-chemin-tier0');
  const status = page.getByLabel("Résultat de l'analyse");
  await expect(status).toContainText('4 relations');
  await expect(status).toContainText('hors périmètre');
  await page.getByLabel('Éviter le hors-périmètre').check();
  await expect(status).toContainText('7 relations');

  await status.getByRole('button', { name: 'e-09' }).click();
  const detail = page.getByLabel('Détail de la sélection');
  await expect(detail).toContainText('AddMember');
  await detail.getByRole('button', { name: 'Simuler la suppression' }).click();
  await expect(status).toContainText('Aucun chemin de l.perrin');
  await page.reload();
  await expect(status).toContainText('Comptes exposés : 5 sur 12');

  await page.getByRole('button', { name: 'Utilisateur svc-sauvegarde' }).click();
  await detail.getByRole('button', { name: "Partir d'ici" }).click();
  await expect(status).toContainText('2 relations');
});
