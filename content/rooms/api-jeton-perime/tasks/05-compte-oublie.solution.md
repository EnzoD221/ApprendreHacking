```bash
curl -s -H "Authorization: Bearer $NEUF" http://stocks.lab:8090/api/journal-acces | jq '.acces[] | select(.expire == null)'
```

Si la réponse est `jeton_expire`, renouvelle : le jeton ne dure que deux minutes.

Réponse : **svc-export**.
