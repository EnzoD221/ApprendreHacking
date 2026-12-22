### Impact métier
Le fichier de secrets contient les identifiants de la base de données et la clé de signature des sessions : un attaquant peut **forger des sessions administrateur** et lire toutes les factures (données personnelles et bancaires de clients).

En CVSS 4.0, on est sur une vulnérabilité **élevée à critique** : exploitable à distance, sans authentification, impact fort sur la confidentialité, avec des conséquences en chaîne sur l'intégrité.
