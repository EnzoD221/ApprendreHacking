Ligne 24, le paramètre `matricule` vient de `request.args` (la **source**) et arrive dans `cur.execute(f"…'{matricule}'")` (le **puits**) sans transformation : `?matricule=' OR '1'='1` renvoie les demandes de tous les salariés, et une requête `UNION` peut lire d'autres tables (CWE-89).

Si le SAST affiche une confiance « haute », c'est grâce à son **analyse de teinte** : il a suivi la variable de la source jusqu'au puits. Quand il ne trouve pas de source (ligne 38), il signale quand même le motif, avec une confiance basse, et te laisse trancher.

Correctif : `cur.execute("SELECT … WHERE matricule = ?", (matricule,))`. La ligne 31 du même fichier montre déjà le bon modèle.
