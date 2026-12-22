**Ticket EXP-2207 : « le statut marche une fois sur deux »**

Deux collègues de *Nordlys* (entreprise fictive) ont scanné `statut.lab` (172.30.66.30) à quelques secondes d'écart. L'un a vu un service, l'autre non. Chacun accuse l'outil de l'autre.

Ta mission : établir ce qui tourne vraiment sur cette machine, **mesurer** la panne et en trouver la cause.

> Le service est fragile : une requête par seconde au maximum.

**Avant de commencer** : `pnpm lab:up` puis `pnpm lab:build` dans PowerShell (une seule fois), puis clique sur **Démarrer le lab** dans l'onglet **Lab Docker**. Les commandes se tapent dans l'onglet **Terminal Kali**.
