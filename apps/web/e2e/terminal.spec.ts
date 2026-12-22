import { expect, test, type Page } from '@playwright/test';

/**
 * Terminal Kali (Phase 2) : xterm.js ⇄ WebSocket relayé par Next ⇄ API ⇄ faux moteur Docker.
 * Le faux moteur simule le shell de l'AttackBox et son marqueur de journalisation.
 */

const screen = (page: Page) => page.locator('[data-testid="kali-terminal"] .xterm-rows');

async function typeCommand(page: Page, cmd: string) {
  await page.locator('[data-testid="kali-terminal"] .xterm').click();
  await page.keyboard.type(cmd);
  await page.keyboard.press('Enter');
}

test('terminal : shell, journal des commandes, sortie de scope et cheat-sheet', async ({ page }) => {
  await page.goto('/rooms/terminal-premier-contact');
  await expect(page.getByRole('heading', { name: 'Premier contact' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Terminal Kali/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('kali-terminal')).toHaveAttribute('data-phase', 'connected');
  await expect(screen(page)).toContainText('operator@attackbox');

  await typeCommand(page, 'whoami');
  await expect(screen(page)).toContainText(/whoami\s*operator/);

  // Plage entière : contient la passerelle hors scope → incident visible dans le journal.
  await typeCommand(page, 'nmap -sT 172.30.66.0/24');
  await expect(screen(page)).toContainText('Cible hors scope');
  await expect(page.getByRole('tab', { name: /Journal \(1\)/ })).toBeVisible();
  await page.getByRole('tab', { name: /Journal/ }).click();
  await expect(page.getByText('Sortie de scope')).toBeVisible();

  // La cheat-sheet insère une commande au prompt, sans l'exécuter.
  await page.getByRole('tab', { name: /Cheat-sheet/ }).click();
  const nmap = page.getByTestId('cheatsheet-nmap');
  await nmap.locator('summary').click();
  await nmap.getByRole('button', { name: 'Insérer dans le terminal : nmap -sT <IP>' }).click();
  await expect(page.getByRole('tab', { name: /Terminal Kali/ })).toHaveAttribute('aria-selected', 'true');
  await expect(screen(page)).toContainText('$ nmap -sT <IP>');

  // Changer d'onglet ne coupe pas la session.
  await expect(page.getByTestId('kali-terminal')).toHaveAttribute('data-phase', 'connected');

  // La page Cheat-sheet affiche les commandes apprises.
  await page.goto('/cheatsheet');
  await expect(page.getByRole('heading', { name: 'Cheat-sheets' })).toBeVisible();
  await expect(page.getByTestId('command-history')).toContainText('$ whoami');
  await expect(page.getByTestId('command-history')).toContainText('$ nmap -sT 172.30.66.0/24');
  await expect(page.getByTestId('cheatsheet-nmap')).toContainText('utilisée 1×');
});

test('terminal : les raccourcis Alt+n du cockpit restent actifs dans xterm', async ({ page }) => {
  await page.goto('/rooms/terminal-premier-contact');
  await expect(page.getByTestId('kali-terminal')).toHaveAttribute('data-phase', 'connected');
  await page.locator('[data-testid="kali-terminal"] .xterm').click();
  await page.keyboard.press('Alt+Digit2');
  await expect(page.getByRole('tab', { name: /Cheat-sheet/ })).toHaveAttribute('aria-selected', 'true');
});
