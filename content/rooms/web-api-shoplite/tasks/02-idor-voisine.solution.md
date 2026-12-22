1. Historique → sélectionner `GET /api/v1/orders/1042` → **Envoyer au Repeater**.
2. Dans le Repeater, remplacer la première ligne par `GET /api/v1/orders/1041 HTTP/1.1` (garder le cookie `session`).
3. **Envoyer** : réponse `200` avec un objet `customer` qui n'est pas le tien.

```json
"customer": { "id": 3, "name": "Mathilde Garnier", "email": "m.garnier@exemple.lab" }
```

Réponse : **Mathilde Garnier**. (Sans l'en-tête `Cookie`, la même requête renvoie `401` : l'authentification existe, c'est l'autorisation qui manque.)
