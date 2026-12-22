```bash
curl -s http://stocks.lab:8090/documentation
curl -i -H "Authorization: Bearer $JETON" http://stocks.lab:8090/api/stocks
```

`HTTP/1.1 401 Unauthorized`, avec `"erreur": "jeton_expire"`.

Réponse : **401**.
