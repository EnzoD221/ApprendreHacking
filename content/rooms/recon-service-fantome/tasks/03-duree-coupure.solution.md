```bash
for i in $(seq 60); do
  printf '%s ' "$(date +%T)"
  curl -s -m 1 -o /dev/null -w '%{http_code}\n' http://statut.lab:8088/etat
  sleep 1
done
```

`000` signifie « pas de réponse ». Les séries de `000` durent environ 15 secondes.

Réponse : **15**.
