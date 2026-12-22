Le développeur va vouloir **reproduire** ta trouvaille, puis l'équipe vérifiera le correctif avec la même requête (*re-test*).

**Réponse attendue :** colle la **cible exacte** (chemin + paramètres) qui récupère `/etc/app/secrets.conf`, par exemple `/download?file=...`.

Ta requête sera **rejouée** contre la cible : elle doit renvoyer le secret, pas une erreur.
