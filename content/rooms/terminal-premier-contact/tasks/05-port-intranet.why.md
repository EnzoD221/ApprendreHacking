Trois points à retenir :

- **Cibler précisément.** `nmap 172.30.66.0/24` aurait aussi touché `172.30.66.1`, hors périmètre : le cockpit l'aurait consigné comme incident. En mission réelle, c'est un écart contractuel à déclarer.
- **Adapter la technique aux droits.** Sans privilèges, `-sT` (connexion TCP complète) remplace `-sS`. Il est plus lent et plus visible dans les journaux de la cible.
- **Ne pas s'arrêter aux ports connus.** Par défaut, nmap ne teste que les 1000 ports les plus courants ; les services internes tournent souvent sur 8080, 8443, 9000… `-p-` couvre les 65 535 ports TCP.
