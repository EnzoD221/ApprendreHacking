Le piège vient de la **méthode** : si tu comptes les IP sans filtrer d'abord le type d'événement, tu arrives à `192.0.2.14`, un compte de sauvegarde qui se connecte (avec succès, par clé) toutes les quelques minutes. C'est un **faux positif** classique en SOC.

La bonne démarche :
1. définir précisément ce qu'on cherche (« échec d'authentification » = `Failed password`) ;
2. filtrer, **puis** extraire et compter ;
3. vérifier le résultat sur quelques lignes brutes avant de le rapporter.

Côté défense, ces volumes d'échecs depuis une même IP justifient une limitation de tentatives (fail2ban, `MaxAuthTries`) et, mieux, la désactivation de l'authentification par mot de passe au profit des clés.
