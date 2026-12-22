### Ce que contient une bonne preuve de concept
Dans le rapport, la section PoC contient :
1. la **requête brute exacte** (copiable) ;
2. la **réponse** tronquée montrant l'impact (secret masqué partiellement : `MJH{d0ub…}`) ;
3. les **prérequis** (aucun ici : non authentifié) ;
4. une commande de rejeu : `curl -sk 'https://10.10.20.9:8443/download?file=…'`.

Les plateformes de **pentest continu** utilisent le même rejeu automatique : chaque vulnérabilité est rejouée après chaque déploiement pour vérifier qu'elle ne réapparaît pas.
