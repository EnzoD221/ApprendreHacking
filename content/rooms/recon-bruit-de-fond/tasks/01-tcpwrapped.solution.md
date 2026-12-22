**Démarche**

1. Dans `scan-1_top1000.nmap`, parcours les blocs « Nmap scan report for … ».
2. Un seul bloc n'a pas de ligne « Not shown: … closed » et liste des ports en série : 1, 3, 7, 9, 13…
3. La colonne `SERVICE` affiche `tcpwrapped` partout, sans aucune version. Un vrai serveur n'expose pas 1000 services muets : c'est un pare-feu ou un équipement qui accepte toutes les connexions puis les coupe.

**Réponse :** `10.10.20.3`
