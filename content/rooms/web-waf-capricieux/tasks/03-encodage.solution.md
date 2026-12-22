**Démarche**

1. `GET /` affiche une note de version sur la « compatibilité avec les anciens liens encodés » : l'application décode le paramètre une seconde fois.
2. La chaîne de traitement est donc : le WAF voit la requête brute, le framework décode une fois, l'application décode encore une fois.
3. Le caractère `%` s'encode en `%25`. Une séquence encodée deux fois, comme `%252f`, apparaît au WAF comme du texte inoffensif. Après le premier décodage, elle devient `%2f`, puis `/` après le second.
4. Cet écart d'interprétation entre deux composants est référencé CWE-174.

**Réponse :** `double encodage`
