1. Onglet **Navigateur** → lien « Connexion » → renseigner `camille.martin@exemple.lab` / `Demo2026!` → « Se connecter ».
2. Le serveur répond `302` vers `/account` et pose le cookie `session=sl_…` (visible dans l'Historique).
3. Cliquer sur « Ma dernière commande n°1042 (API) ».
4. Dernière ligne de l'Historique : `GET /api/v1/orders/1042` → `200`, réponse JSON.

Réponse : **`/api/v1/orders/1042`**.
