Deux sources dominent les échecs :

| IP | échecs | comptes distincts | profil |
|---|---|---|---|
| 203.0.113.250 | 160 | **1** (svc-backup) | toutes les 3 min, `backup-agent/2.1` : script au mot de passe expiré |
| 198.51.100.23 | 134 | **45** | 3 vagues en 30 min, `python-requests` : **pulvérisation** |

Si tu ne comptes que les échecs, tu tombes sur le faux positif. L'agrégat `dc(user.name)` (nombre de valeurs distinctes) fait ressortir l'attaque : un attaquant qui essaie quelques mots de passe très courants sur **tous** les comptes reste sous les seuils de verrouillage par compte.

Détection durable : règle « > 10 comptes distincts en échec depuis une même IP en 30 min ». Remédiation : MFA sur le VPN, mots de passe interdits (`Hiver2026!`…), géoblocage raisonné. Pour le faux positif, corrige le script **et** documente l'exception au lieu d'ignorer l'IP.
