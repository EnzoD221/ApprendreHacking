Essaie les variantes d'encodage URL d'une seule couche : `..%2f`, `%2e%2e%2f`, `%2e%2e/`… Le WAF les connaît (règle `SG-TRAV-002`).

Mais rappelle-toi la chaîne de traitement : le WAF inspecte la requête **brute**, le framework **décode une fois** le paramètre, puis l'application… fait peut-être autre chose.

Indice métier : dans la page d'accueil, l'équipe a laissé une note de version sur la « compatibilité avec les anciens liens encodés ».

**Question :** quelle technique d'encodage permet de passer sous le radar du WAF ? (deux mots)
