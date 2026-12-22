Vecteur : `CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N` → **7.1 (Élevée)**.

Les choix qui comptent :
- **PR:L** : un compte client suffit (et s'obtient librement), mais il en faut un ;
- **VC:H** : l'énumération donne accès à **toutes** les commandes (et non à une donnée isolée) ;
- **VI:N / VA:N** : la route est en lecture seule.

CVSS 4.0 sépare désormais l'impact sur le **système vulnérable** (V*) et sur les **systèmes en aval** (S*), et remplace « Scope » de CVSS 3.1. Le score de base n'est qu'un point de départ : les métriques d'environnement (ex. `CR:H` pour des données personnelles) permettent au client d'ajuster la priorité.
