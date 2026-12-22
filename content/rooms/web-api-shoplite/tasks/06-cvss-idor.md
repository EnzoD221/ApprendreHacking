Ouvre l'onglet **Rapport** et ajoute la vulnérabilité « IDOR sur /api/v1/orders/{id} ». Évalue-la avec le **calculateur CVSS 4.0** intégré, à partir de ces constats :

- exploitable **à distance**, sans condition particulière ni prérequis de déploiement ;
- nécessite un **compte client** ordinaire, **aucune interaction** d'un autre utilisateur ;
- divulgue des données personnelles de **tous** les clients (confidentialité), sans permettre de les modifier ni de perturber le service ;
- **aucun** impact sur d'autres systèmes.

**Réponse attendue** : le score de base CVSS 4.0 (ex. `5.3`).
