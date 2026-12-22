```bash
curl -s --retry 20 --retry-delay 2 --retry-connrefused http://statut.lab:8088/journal
```

La ligne ERROR indique : `sonde de vivacité en échec : arrêt du service demandé par le superviseur`.

Réponse : **sonde de vivacité** (liveness probe).
