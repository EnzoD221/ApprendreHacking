**Démarche**

1. Le second scan ne vise que `10.10.20.7` et `10.10.20.9` : compare uniquement les ports communs.
2. Sur l'imprimante `10.10.20.7`, le port `9100/tcp` (jetdirect) passe de `open` à `filtered`.
3. Les autres ports gardent le même état. Quand un port change d'état entre deux scans, note-le et refais le test avant de conclure.

**Réponse :** `9100`
