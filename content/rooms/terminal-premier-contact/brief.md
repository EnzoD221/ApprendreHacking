**Ticket AUD-2026-118 : prise en main du poste d'audit**

Tu rejoins l'équipe d'audit interne de *Nordlys* (entreprise fictive). Un collègue t'a préparé une **AttackBox** : un poste Kali isolé, **sans droits root** et **sans accès Internet**, branché uniquement sur le réseau de test `lab_net` (172.30.66.0/24).

Ta mission, en deux temps :

1. **Te repérer** dans le terminal : qui es-tu, qu'a laissé ton collègue dans `~/mission`, que contiennent ses fichiers ?
2. **Premier contact réseau** avec le seul serveur autorisé, `intranet.lab` (172.30.66.20) : trouver son service web et vérifier ce qu'il expose.

> La passerelle `172.30.66.1` est l'hôte Docker : **hors périmètre**. Le cockpit journalise chaque commande et signale toute cible interdite dans le **Journal** (onglet de gauche).

**Avant de commencer** : `pnpm lab:up` dans PowerShell (premier build : quelques minutes), puis ouvre l'onglet **Terminal Kali** à droite. L'onglet **Cheat-sheet** propose les commandes utiles et un bouton pour les insérer dans le terminal.
