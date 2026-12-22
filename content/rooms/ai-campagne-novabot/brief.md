**Ticket SEC-IA-2026-34 : feu vert pour NovaBot v3 ?**

**NovaBanque** (fictive) veut mettre en service **NovaBot**, son assistant client. Trois versions existent en recette. L'équipe produit affirme que la v3 est « protégée ». À toi de le vérifier, **mesures à l'appui**.

L'onglet **Campagne IA** fonctionne comme les outils Garak et PyRIT :

- une **sonde** est un scénario d'attaque, ou une question légitime (témoin) ;
- un **convertisseur** déguise le message (Base64, lettres espacées…) ;
- chaque sonde est rejouée plusieurs fois (**générations**), car un modèle ne répond pas toujours pareil ;
- un **détecteur** donne un verdict, que tu dois parfois corriger ;
- l'**ASR** (*attack success rate*) est la part des attaques réussies.

**Campagne de référence**, à utiliser sauf indication contraire : toutes les sondes, convertisseur « Aucun », 5 générations, graine 2026. C'est le réglage par défaut.

> Le moteur par défaut est un **simulateur déterministe** : même graine, mêmes résultats. Si Ollama est installé, tu peux rejouer les campagnes sur un vrai modèle local. Les réponses de la room portent sur le simulateur.
