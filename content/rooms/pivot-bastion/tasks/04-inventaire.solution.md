```bash
# sur l'AttackBox (quitte d'abord le bastion avec « exit »)
ssh -f -N -L 9000:coffre.interne.lab:8200 -p 2222 audit@bastion.lab
curl -s http://127.0.0.1:9000/inventaire
pkill -f 9000:coffre        # ferme le tunnel
```

Réponse : `MJH{le_bastion_est_un_passage_oblige}`.
