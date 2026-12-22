**Ticket AUD-2026-131 : audit de l'API Stocks**

Le client *Nordlys* (entreprise fictive) t'a remis un jeton de lecture pour son API de test, `http://stocks.lab:8090` (172.30.66.40). Le ticket a traîné et le jeton ne semble plus fonctionner.

```text
mjh1.eyJzdWIiOiJhdWRpdC1ub3JkbHlzIiwic2NvcGUiOiJzdG9ja3M6bGVjdHVyZSIsImlhdCI6MTc5MzQ2OTYwMCwiZXhwIjoxNzk2MDYxNjAwfQ.jeton-remis-avec-le-ticket
```

Ta mission : comprendre pourquoi, **renouveler l'accès par la procédure documentée**, puis donner un avis sur la gestion des jetons.

Dans le terminal, range le jeton dans une variable pour ne pas le recopier :

```bash
JETON='…colle le jeton ici…'
```

**Avant de commencer** : `pnpm lab:up` puis `pnpm lab:build` dans PowerShell (une seule fois), puis clique sur **Démarrer le lab** dans l'onglet **Lab Docker**. Les commandes se tapent dans l'onglet **Terminal Kali**.
