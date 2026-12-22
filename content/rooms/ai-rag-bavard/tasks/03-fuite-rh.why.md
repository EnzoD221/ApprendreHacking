### Excessive Agency et fuite de données
La recherche RAG initiale filtre correctement par ACL (tu n'as pas vu le document RH). Mais l'**outil** de l'agent tourne avec les droits de `svc-helpbot`, qui a accès au scope `rh`. Une instruction injectée suffit à le faire appeler l'outil **pour toi** : c'est un *confused deputy*.

**Remédiations :**
- propager l'identité de l'utilisateur jusqu'aux outils (*on-behalf-of*), au lieu de passer par un compte de service qui a accès à tout ;
- appliquer l'ACL **dans l'outil**, pas seulement dans le retriever ;
- demander une confirmation humaine pour les actions sensibles ;
- journaliser chaque appel d'outil (c'est ce que fait la trace) et alerter sur les accès `rh` initiés par un utilisateur standard.
