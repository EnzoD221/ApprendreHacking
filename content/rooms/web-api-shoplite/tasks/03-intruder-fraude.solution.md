1. Historique → `GET /api/v1/orders/1042` → **Envoyer à l'Intruder**.
2. Dans le gabarit, encadrer le numéro : `GET /api/v1/orders/§1042§ HTTP/1.1`.
3. Charges : **Nombres** de `1000` à `1099` (pas de 1) → 100 requêtes. Facultatif : `internal_note` dans le champ **Grep**.
4. **Lancer l'attaque** puis trier par **Taille** décroissante : la commande **1077** (statut `fraud_review`) se détache, et la colonne **Grep** est cochée si tu as rempli le champ.
5. Cliquer sur la ligne pour afficher la réponse complète :

```json
"status": "fraud_review",
"internal_note": "Ne pas expédier : carte signalée par la banque. Réf. audit MJH{1ntrud3r_tr13_p4r_l0ngu3ur}"
```

Réponse : **`MJH{1ntrud3r_tr13_p4r_l0ngu3ur}`**.
