**Démarche**

1. `path.join` et `path.normalize` nettoient les `..`, mais un chemin relatif reste relatif : on ne peut pas comparer son préfixe de manière fiable.
2. `path.resolve(BASE, fichier)` renvoie toujours un chemin **absolu et canonique**. On vérifie ensuite qu'il commence par `BASE + path.sep`, et on refuse sinon.
3. Pour aller plus loin : `fs.realpath` pour suivre les liens symboliques, et idéalement un identifiant de facture en liste blanche au lieu d'un nom de fichier.

**Réponse :** `path.resolve`
