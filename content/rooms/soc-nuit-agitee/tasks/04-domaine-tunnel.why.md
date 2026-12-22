120 requêtes **TXT** en trois minutes vers `<32 caractères hexadécimaux>.t.cdn-sync-update.lab` : chaque sous-domaine transporte un morceau de données. Le serveur DNS de l'attaquant, autoritaire pour ce domaine, les reçoit **via les résolveurs de l'entreprise**, même si le serveur n'a pas d'accès Internet direct. C'est un **tunnel DNS** (MITRE ATT&CK T1071.004 / T1048).

Indices à surveiller : longueur et entropie des sous-domaines, nombre de sous-domaines uniques par domaine parent, part anormale de requêtes TXT, domaines récemment enregistrés au nom « crédible » (*cdn*, *update*, *sync*).

Défense : résolveurs internes avec journalisation et filtrage (RPZ), blocage du DNS direct vers Internet, détection sur l'entropie.
