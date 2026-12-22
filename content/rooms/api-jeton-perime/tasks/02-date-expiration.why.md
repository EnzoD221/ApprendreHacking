Un jeton **signé** n'est pas **chiffré** : n'importe qui peut lire son contenu. La signature garantit seulement que personne ne l'a modifié. Changer `exp` à la main donnerait un jeton refusé.

Vérifier la date soi-même permet aussi de repérer un serveur dont l'horloge est décalée.
