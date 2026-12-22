**Démarche**

1. Sur `10.10.20.9`, le port 22 n'apparaît pas : il fait partie des ports fermés.
2. Le port `2222/tcp` est identifié par la détection de version (`-sV`) comme `OpenSSH 9.6p1 Ubuntu`. Nmap ne se fie pas au numéro de port : il lit la bannière.
3. La ligne 8 de l'historique (`ssh -p 2222 audit@10.10.20.9`) confirme l'usage.

**Réponse :** `2222`
