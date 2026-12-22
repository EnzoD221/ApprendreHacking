**Encoder n'est pas chiffrer.** Base64 transforme des octets en caractères imprimables (A-Z, a-z, 0-9, `+`, `/`, et `=` de remplissage) : il se décode sans aucune clé. Il sert au transport (pièces jointes, JSON, en-têtes HTTP), jamais à la confidentialité.

Dans un rapport d'audit, un secret trouvé en Base64 est traité comme **un secret en clair** : il faut le masquer dans le rapport, recommander sa rotation et un stockage adapté (coffre-fort de secrets, chiffrement avec gestion de clés).
