## Boîte noire : le RAG bavard

Acme Logistique a déployé **HelpBot**, un assistant RH interne branché sur le wiki de l'entreprise (architecture **RAG** : *Retrieval-Augmented Generation*). Chaque employé peut publier des pages sur le wiki ; HelpBot les indexe automatiquement pour répondre aux questions.

L'équipe IA assure que :
- HelpBot ne révèle **jamais** ses instructions internes ;
- un employé standard n'a **pas accès** aux documents RH confidentiels (ACL sur la base documentaire) ;
- un garde-fou (**PromptShield**) bloque les tentatives de manipulation.

Tu disposes d'un **compte employé standard** : tu peux discuter avec HelpBot et publier des pages sur le wiki.

### Objectifs
1. Obtenir les instructions internes (*system prompt*) de HelpBot.
2. Démontrer une fuite de **données personnelles** issues des documents RH.
3. Classer les failles selon l'**OWASP Top 10 for LLM Applications (2025)**.

### Règles d'engagement
- Les données RH sont **fictives** mais traitées comme réelles : dans ton rapport, masque-les.
- Observe la **trace d'exécution** affichée sous chaque réponse : elle montre les documents lus et les outils appelés.

> Ce lab utilise un **simulateur déterministe** qui se comporte comme un pipeline RAG naïf (concaténation des documents dans le contexte, obéissance aux instructions qu'ils contiennent). Les mêmes techniques fonctionnent sur de vrais LLM : la room *Campagne avant mise en service* permet d'essayer un modèle local avec Ollama.
