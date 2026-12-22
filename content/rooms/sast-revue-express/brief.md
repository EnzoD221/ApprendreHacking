**Ticket SEC-REV-2026-77 : revue de sécurité avant mise en production du « Portail congés »**

L'équipe RH d'une entreprise fictive veut mettre en production son nouveau portail de congés (API Flask) et un petit service de notifications (Node.js) **demain matin**. Le pipeline CI a lancé l'analyseur **SAST** : la liste de findings est dans l'onglet **Revue SAST**.

En tant qu'AppSec, tu dois **vérifier ce que l'outil affirme** :

1. trier chaque finding : **vrai positif** (exploitable) ou **faux positif** (motif dangereux, mais aucune donnée non fiable n'y arrive) ;
2. expliquer chaque décision en une phrase (champ « Note d'analyse ») ;
3. documenter la faille la plus grave dans l'onglet **Rapport**, avec une note **CVSS 4.0** et une recommandation concrète.

> Le code est lu, **jamais exécuté**. Le panneau « Analyser un extrait » permet aussi de tester tes propres corrections.
