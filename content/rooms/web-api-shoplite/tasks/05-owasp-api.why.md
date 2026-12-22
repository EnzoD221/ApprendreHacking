**API1:2023, Broken Object Level Authorization (BOLA)** : le contrôle d'accès au niveau de l'**objet** manque. C'est la faille d'API la plus répandue, car chaque route qui reçoit un identifiant doit refaire la vérification.

À ne pas confondre avec **API5:2023, Broken Function Level Authorization (BFLA)** : accéder à une **fonction** réservée (une route `/admin`, une méthode `DELETE`) avec un rôle insuffisant.

En CWE, la faille correspond à **CWE-639** (*Authorization Bypass Through User-Controlled Key*). Citer les deux références aide l'équipe de développement à trouver la documentation de correction.
