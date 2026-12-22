L'équipe anti-fraude a bloqué **une** commande entre les numéros **1000 et 1099**, et y a laissé une **note interne** qui n'aurait jamais dû être exposée par l'API.

Plutôt que de tester cent numéros à la main, utilise l'**Intruder**. Envoie ta requête à l'Intruder, place la position à faire varier, génère les charges, lance l'attaque, puis analyse les résultats (code HTTP, **taille** de la réponse, recherche de texte).

**Réponse attendue** : le flag présent dans la note interne.
