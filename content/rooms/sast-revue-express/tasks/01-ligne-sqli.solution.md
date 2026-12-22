Onglet **Revue SAST** → findings `MJH-SQLI-001` :

| Ligne | Confiance | Donnée non fiable |
|---|---|---|
| 24 | haute | `matricule` (← `request.args.get`) |
| 38 | basse | aucune (`TABLE_AUDIT` est une constante) |

Réponse : **24**.
