Sans `PermitOpen`, tout compte du bastion pourrait ouvrir un tunnel vers n'importe quelle machine interne, y compris la paie. C'est l'oubli le plus fréquent sur un bastion.

À recommander en complément : authentification par clé et second facteur, filtrage réseau en sortie du bastion, journalisation des redirections (`LogLevel VERBOSE`) et alerte sur les connexions inhabituelles.
