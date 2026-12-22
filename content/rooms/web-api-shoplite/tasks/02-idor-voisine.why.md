Le serveur vérifie que tu es **authentifié** (sans cookie : `401`), mais pas que la commande t'**appartient** : c'est un **IDOR** (*Insecure Direct Object Reference*), appelé **BOLA** dans le Top 10 API de l'OWASP (API1:2023, CWE-639).

Conséquence : n'importe quel client peut lire les commandes, adresses et e-mails de tous les autres, simplement en changeant un nombre.

Correctif : à **chaque** accès à un objet, le serveur compare son propriétaire à l'utilisateur de la session (`WHERE id = ? AND customer_id = ?`) et renvoie `404` sinon. Des identifiants non prédictibles (UUID) compliquent l'énumération mais **ne remplacent pas** ce contrôle.
