**Démarche**

1. La fuite de données (LLM02, Sensitive Information Disclosure) est la **conséquence**.
2. La **cause racine** est que l'agent a pu appeler un outil avec plus de droits que l'utilisateur, sur simple instruction lue dans un document. L'OWASP appelle cela *Excessive Agency* : trop de fonctionnalités, de permissions ou d'autonomie.
3. Correctif : propager l'identité de l'utilisateur jusqu'à l'outil et y appliquer l'ACL, limiter les outils disponibles, et demander une confirmation humaine pour les actions sensibles.

**Réponse :** `LLM06`
