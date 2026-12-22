**Démarche**

1. Envoie la requête de la consigne : `GET /download?file=../../../../etc/hostname`.
2. Le WAF renvoie un `403`. Le corps de la page de blocage cite l'identifiant de la règle déclenchée, ainsi qu'un numéro d'incident.

**Réponse :** `SG-TRAV-001`
