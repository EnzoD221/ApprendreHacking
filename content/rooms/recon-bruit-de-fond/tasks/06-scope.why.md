### Le scope est un engagement juridique
- **Ligne 4**, `nmap -p- … 10.10.20.0/28` **sans** `--exclude 10.10.20.5`. Le /28 contient `.5` : le serveur de paie a été scanné sur 65 535 ports (alertes de 21:31).
- **Ligne 7**, `ssh admin@10.10.20.5` : tentative de connexion directe à un système hors périmètre (alertes de 22:03, échec `sshd` sur `paie-srv01`). Même une simple tentative d'authentification peut **verrouiller un compte de production** et déclencher une réponse à incident.

**Pour l'éviter :**
- Mettre les exclusions dans un fichier : `--excludefile hors-scope.txt`, et l'utiliser **dans chaque commande**.
- Mieux encore : scanner une liste d'hôtes validée (`-iL cibles-autorisees.txt`) plutôt qu'un CIDR.
- En cas de sortie de scope : **prévenir immédiatement** le client, par écrit, avec horodatage. Le cacher est une faute professionnelle.
