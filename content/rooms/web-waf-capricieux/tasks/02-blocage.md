Le paramètre `file` ressemble à un nom de fichier lu sur le disque. Teste un **path traversal** classique :

```
GET /download?file=../../../../etc/hostname
```

Le WAF va réagir, et sa réponse est utile : lis attentivement la page de blocage.

**Question :** quel est l'identifiant de la règle WAF qui t'a bloqué ?
