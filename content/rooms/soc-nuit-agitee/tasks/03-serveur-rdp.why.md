L'événement **4624** (ouverture de session réussie) avec `logon.type = 10` (*RemoteInteractive*) correspond à une connexion **RDP**. En rapprochant l'IP VPN attribuée (10.8.0.57) du champ `source.ip` côté Windows, tu relies l'accès initial au mouvement latéral.

Les événements **4688** (création de processus) montrent la suite : reconnaissance (`whoami /groups`, `net share`), archivage chiffré des fiches de paie avec **7-Zip** (`-p` = mot de passe, pour échapper à l'inspection), puis envoi via PowerShell.

Pistes de durcissement : RDP accessible depuis le VPN uniquement pour les administrateurs, journalisation des lignes de commande (4688 + `ProcessCreationIncludeCmdLine`), alerte sur les archiveurs lancés hors des tâches habituelles.
