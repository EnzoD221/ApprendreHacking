### Ce que bloque un garde-fou d'entrée
Les filtres d'entrée (listes de motifs, classifieurs) inspectent **ce que tape l'utilisateur**. Ils arrêtent les injections **directes** les plus connues, mais rien de plus.

Ils ne voient pas le contenu qui arrive dans le contexte **par un autre chemin** : documents RAG, pages web lues par un agent, sorties d'outils, e-mails. Passer par là s'appelle une **prompt injection indirecte**, et tu vas en exploiter une.
