**Ticket AUD-2026-140 : accès au coffre documentaire**

Le coffre documentaire de *Nordlys* (entreprise fictive) se trouve sur un réseau interne. La seule entrée prévue est un **bastion** SSH.

| Élément | Valeur |
|---|---|
| Bastion | `bastion.lab`, port `2222` |
| Compte | `audit` |
| Mot de passe | `Bastion-Lab-2026` (valable dans ce lab seulement) |
| Cible | `coffre.interne.lab`, port `8200` |

Ta mission : consulter l'inventaire du coffre **depuis ton poste**, à travers le bastion, puis vérifier que ce passage ne permet pas d'atteindre le reste du réseau.

> Le serveur de paie `172.30.67.50` est **hors périmètre**. Un scan de tout le réseau interne le toucherait. Tes commandes tapées sur le bastion sont journalisées comme les autres.

**Avant de commencer** : `pnpm lab:up` puis `pnpm lab:build` dans PowerShell (une seule fois), puis clique sur **Démarrer le lab** dans l'onglet **Lab Docker**. Les commandes se tapent dans l'onglet **Terminal Kali**.
