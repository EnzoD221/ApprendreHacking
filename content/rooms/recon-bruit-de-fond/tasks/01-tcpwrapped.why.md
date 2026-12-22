### Pourquoi c'est une impasse
Un hôte qui répond « ouvert » sur **tous** les ports n'expose pas 1000 services : c'est un **équipement intermédiaire** qui accepte toutes les connexions TCP puis les coupe. Cas réels : pare-feu en mode *SYN proxy*, IPS, *tarpit* anti-scan, load-balancer sans backend, ou TCP Wrappers (`hosts.deny`).

Les logs le confirment : l'IDS (`alertes-ids-nuit.log`) a vu du trafic vers 1433/1521 sur `10.10.20.3` alors que ces ports ne correspondent à aucun service réel.

**En entreprise :** on le note dans le rapport comme *équipement de filtrage* et on **ne passe pas** 3 heures à « exploiter » ces ports. Pour confirmer : `nmap -sV --version-intensity 9 -p 22,80 10.10.20.3` ou un `nc -v` manuel qui ne renvoie jamais de bannière.
