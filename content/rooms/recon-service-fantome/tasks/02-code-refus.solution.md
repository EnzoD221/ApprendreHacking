```bash
curl -m 3 http://statut.lab:8088/etat; echo "code : $?"
```

À relancer jusqu'à tomber sur une coupure : `Failed to connect`, puis `code : 7`.

Réponse : **7**.
