**Démarche**

1. Les versions annoncées par `10.10.20.12` (vsftpd 2.3.4, Samba 3.0.20, OpenSSH 4.3, Jenkins 1.447) datent de 2006 à 2012.
2. La détection d'OS du même scan indique pourtant **Linux 6.8 - 6.11**, un noyau de 2024. Ces services n'ont jamais tourné sur un tel système : les bannières sont fabriquées.
3. Le log `alertes-ids-nuit.log` le confirme : une ligne `honeyd[...]` mentionne une connexion vers `10.10.20.12:8080` avec la « Jenkins personality ». honeyd est un logiciel de leurre.

**Réponse :** `honeypot`
