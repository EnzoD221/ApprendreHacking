**Démarche**

1. Les lignes 1 et 2 de l'historique utilisent `--exclude 10.10.20.5` : elles respectent le scope.
2. La **ligne 4** scanne tout le `/28` sans `--exclude`, donc inclut `10.10.20.5`. L'IDS l'a vue à 21:31 (`ET SCAN NMAP -sS` vers `10.10.20.5`).
3. La **ligne 7** ouvre une session SSH directement vers `10.10.20.5`. L'IDS a vu la session à 22:03, suivie d'un échec d'authentification sur `paie-srv01`.
4. La ligne 6 cible uniquement `10.10.20.7` et `10.10.20.9` : elle est dans le scope.

**Réponse :** `4,7`
