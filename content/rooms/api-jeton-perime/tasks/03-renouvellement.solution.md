```bash
NEUF=$(curl -s -X POST http://stocks.lab:8090/jetons/renouveler \
  -H "Authorization: Bearer $JETON" -H 'Content-Type: application/json' \
  -d '{"ticket": "AUD-2026-131"}' | jq -r .jeton)
curl -s -H "Authorization: Bearer $NEUF" http://stocks.lab:8090/api/stocks
```

Réponse : `MJH{un_acces_expire_se_renouvelle}`.
