import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 3 : outils pro dans le cockpit (proxy, SIEM, PCAP, SAST, rapport CVSS 4.0).
 * Les cibles sont simulées par l'API : aucune requête réseau réelle.
 */

async function openTool(page: Page, name: RegExp) {
  await page.getByRole('tablist', { name: 'Outils' }).getByRole('tab', { name }).click();
}

test('proxy : connexion, interception du prix, Repeater (IDOR) et Intruder', async ({ page }) => {
  await page.goto('/rooms/web-api-shoplite');
  await expect(page.getByRole('tab', { name: /Proxy HTTP/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const browser = page.getByTestId('browser-page');

  // Navigateur intégré : connexion (POST → 302 → cookie de session suivi automatiquement).
  await page.getByLabel('Adresse').fill('https://shop.lab/login');
  await page.getByRole('button', { name: 'Aller' }).click();
  await browser.locator('input[name="email"]').fill('camille.martin@exemple.lab');
  await browser.locator('input[name="password"]').fill('Demo2026!');
  await browser.getByRole('button', { name: 'Se connecter' }).click();
  await expect(browser).toContainText('Mon compte');

  // Interception : le prix vient d'un champ caché ; on le modifie avant transmission.
  await page.getByLabel('Adresse').fill('https://shop.lab/product/1');
  await page.getByRole('button', { name: 'Aller' }).click();
  await expect(browser).toContainText('Casque audio Nova');
  await page.getByLabel('Interception activée').check();
  await browser.getByRole('button', { name: 'Acheter maintenant' }).click();
  await expect(page.getByText(/Requête retenue par l.interception/)).toBeVisible();
  await page.getByRole('tab', { name: /Interception/ }).click();
  const intercepted = page.getByLabel('Requête interceptée');
  await expect(intercepted).toHaveValue(/unit_price=49\.90/);
  await intercepted.fill(
    (await intercepted.inputValue()).replace('unit_price=49.90', 'unit_price=0.01'),
  );
  await page.getByRole('button', { name: 'Transmettre (Forward)' }).click();
  await page.getByLabel('Interception activée').uncheck();
  await page.getByRole('tab', { name: 'Navigateur' }).click();
  await expect(browser).toContainText('MJH{');

  // Historique → Repeater : la commande voisine est lisible (IDOR).
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page
    .getByRole('row', { name: /POST shop\.lab \/checkout/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Envoyer au Repeater' }).click();
  const repeater = page.getByLabel('Requête du Repeater');
  const raw = await repeater.inputValue();
  const cookie = /Cookie: [^\n]+/.exec(raw)?.[0] ?? '';
  expect(cookie).toContain('session=');
  await repeater.fill(`GET /api/v1/orders/1041 HTTP/1.1\nHost: shop.lab\n${cookie}\n\n`);
  await repeater.press('Control+Enter');
  await expect(page.getByTestId('proxy-response').last()).toContainText('Mathilde Garnier');

  // Intruder : énumération 1000-1099, tri par taille, la commande frauduleuse ressort.
  await page.getByRole('button', { name: '→ Intruder' }).click();
  const tpl = page.getByLabel("Gabarit de l'Intruder");
  await tpl.fill(`GET /api/v1/orders/§1041§ HTTP/1.1\nHost: shop.lab\n${cookie}\n\n`);
  await page.getByLabel('De', { exact: true }).fill('1000');
  await page.getByLabel('À', { exact: true }).fill('1099');
  await page.getByLabel('Grep').fill('internal_note');
  await page.getByRole('button', { name: "Lancer l'attaque" }).click();
  const results = page.getByRole('table', { name: "Résultats de l'Intruder" });
  await expect(results.getByRole('row')).toHaveCount(101);
  await results.getByRole('button', { name: /Taille/ }).click();
  await expect(results.getByRole('row').nth(1)).toContainText('1077');
  await expect(results.getByRole('row').nth(1)).toContainText('✓');
});

test('SIEM : agrégation façon stats / dc() et corrélation', async ({ page }) => {
  await page.goto('/rooms/soc-nuit-agitee');
  await expect(page.getByRole('tab', { name: /SIEM/ })).toHaveAttribute('aria-selected', 'true');
  await page
    .getByLabel('Requête SIEM')
    .fill(
      'event.outcome:failure | stats count, dc(user.name) by source.ip | sort -dc(user.name) | head 3',
    );
  await page.getByRole('button', { name: 'Rechercher' }).click();
  const table = page.getByRole('table', { name: 'Résultat tabulaire' });
  await expect(table.getByRole('row').nth(1)).toContainText('198.51.100.23');
  await expect(table.getByRole('row').nth(1)).toContainText('45');

  await page.getByLabel('Requête SIEM').fill('source.ip:198.51.100.23 AND event.outcome:success');
  await page.getByRole('button', { name: 'Rechercher' }).click();
  await expect(page.getByLabel('Événements')).toContainText('j.moreau');
});

test('PCAP : filtre, détail du paquet et suivi du flux TCP', async ({ page }) => {
  await page.goto('/rooms/soc-nuit-agitee');
  await openTool(page, /Analyseur PCAP/);
  await expect(page.getByText(/396 \/ 396 paquets/)).toBeVisible();
  await page.getByLabel("Filtre d'affichage").fill('http.request.method == "POST"');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.getByText(/1 \/ 396 paquets/)).toBeVisible();
  await page.getByRole('table', { name: 'Paquets' }).getByRole('row').nth(1).click();
  await expect(page.getByLabel('Détail du paquet')).toContainText('Hypertext Transfer Protocol');
  await expect(page.getByLabel('Octets (hexadécimal)')).toContainText('0000');
  await page.getByRole('button', { name: 'Suivre le flux TCP' }).click();
  await expect(page.getByTestId('tcp-stream')).toContainText('paie_2026_T4.7z');

  // Filtre invalide : message d'erreur explicite.
  await page.getByLabel("Filtre d'affichage").fill('ip.addr ==');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.getByText(/Filtre invalide : Valeur attendue/)).toBeVisible();
});

test('SAST → rapport : tri, finding noté en CVSS 4.0, tâche dynamique validée', async ({
  page,
}) => {
  await page.goto('/rooms/sast-revue-express');
  await expect(page.getByRole('tab', { name: /Revue SAST/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const list = page.getByLabel('Résultats SAST');
  await list.getByRole('button', { name: /app\.py:38/ }).click();
  await page.getByRole('button', { name: 'Faux positif' }).click();
  await expect(list.getByRole('button', { name: /app\.py:38/ })).toContainText('FP');

  await list.getByRole('button', { name: /app\.py:24/ }).click();
  await expect(page.getByLabel('Détail du résultat')).toContainText('CWE-89');
  await page.getByRole('button', { name: 'Vrai positif' }).click();
  await page.getByRole('button', { name: 'Ajouter au rapport' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Ajouté au rapport' })).toBeVisible();

  await openTool(page, /^Rapport/);
  await page.getByRole('list', { name: 'Findings du rapport' }).getByRole('button').first().click();
  const calc = page.getByLabel('Calculateur CVSS 4.0');
  await calc
    .getByRole('radiogroup', { name: /Confidentialité \(système vulnérable\)/ })
    .getByRole('radio', { name: 'Élevée (H)' })
    .click();
  await calc
    .getByRole('radiogroup', { name: /Intégrité \(système vulnérable\)/ })
    .getByRole('radio', { name: 'Élevée (H)' })
    .click();
  await expect(calc).toContainText('9.3');
  await expect(calc).toContainText('Critique');
  await page.getByLabel('Étapes de reproduction').fill("GET /api/demandes?matricule=' OR '1'='1");
  await page.getByRole('button', { name: 'Enregistrer le finding' }).click();
  await expect(page.getByText('Finding enregistré')).toBeVisible();

  const vector = await calc.getByLabel('Vecteur CVSS 4.0').inputValue();
  expect(vector).toBe('CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N');
  const task = page.locator('#task-rapport-sqli');
  await task.getByRole('textbox').fill(vector);
  await task.getByRole('button', { name: 'Valider' }).click();
  await expect(task.getByText('Comprendre le pourquoi')).toBeVisible();

  // Aperçu Markdown et page des rapports.
  await page.getByRole('button', { name: 'Aperçu' }).click();
  await expect(page.getByTestId('report-preview')).toContainText(
    'Requête SQL construite dynamiquement',
  );
  await page.keyboard.press('Alt+KeyG');
  await expect(page.getByRole('heading', { name: 'Rapports' })).toBeVisible();
  await expect(page.getByLabel('Liste des rapports')).toContainText(
    'Revue de code avant mise en prod',
  );
});
