1. Onglet **Statistiques** → « Requêtes DNS » : 120 noms uniques de la forme `000a…f3.t.cdn-sync-update.lab` (type TXT).
2. Vérification par filtre : `dns.qry.type == TXT && dns.flags.response == 0` → 120 paquets, tous vers `*.t.cdn-sync-update.lab`.
3. Contre-vérification : `dns.qry.name contains "cdn-sync-update"` montre aussi la résolution A de `files.cdn-sync-update.lab` (tâche suivante).

Réponse : **cdn-sync-update.lab**.
