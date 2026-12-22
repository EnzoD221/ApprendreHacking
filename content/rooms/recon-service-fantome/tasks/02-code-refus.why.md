Le code de retour dit **comment** la connexion échoue :

- **7**, connexion refusée : la machine est joignable, aucun programme n'écoute. On cherche du côté du **service**.
- **28**, délai dépassé : les paquets se perdent. On cherche du côté du **réseau** ou du pare-feu.

Cette distinction évite d'ouvrir un ticket à la mauvaise équipe.
