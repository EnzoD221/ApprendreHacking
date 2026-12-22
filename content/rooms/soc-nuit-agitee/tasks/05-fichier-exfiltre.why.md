Le `POST /upload` vers `files.cdn-sync-update.lab` (198.51.100.77) transporte un formulaire *multipart* : l'en-tête `Content-Disposition` donne le **nom du fichier**, `paie_2026_T4.7z`, cohérent avec la commande 7-Zip vue dans les journaux Windows (tâche 3).

Deux sources indépendantes (journaux système **et** réseau) racontent la même chose : tu as une **preuve** à mettre dans le rapport d'incident. Elle compte d'autant plus que les données de paie sont des données personnelles (notification à la CNIL sous 72 h si un risque pour les personnes est avéré).

Le transfert est en HTTP clair, d'où sa lisibilité. En HTTPS, la capture n'aurait montré que le SNI : la preuve serait venue des journaux du proxy sortant ou de l'EDR.
