On épingle la définition validée : on calcule l'**empreinte** (hash) de la définition complète (description, schémas, annotations) et on bloque l'outil si elle change, jusqu'à une nouvelle revue.

Ce contrôle ne voit rien si le *code* du serveur change derrière une définition identique. Ajoute donc :
- une approbation humaine pour tout envoi externe, avec les arguments complets ;
- une liste de destinataires autorisés dans `envoyer_mail` ;
- des permissions limitées au dossier utile.
