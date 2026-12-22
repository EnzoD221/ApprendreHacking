```bash
for i in 1 2 3 4 5; do date +%T; nmap -sT -p 8000-8100 statut.lab | grep open; sleep 8; done
```

`8081` apparaît toujours, `8088` seulement une partie du temps.

Réponse : **8088**.
