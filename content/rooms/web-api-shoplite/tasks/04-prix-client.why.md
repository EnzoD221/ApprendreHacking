Le formulaire transporte un champ **caché** `unit_price` et le serveur calcule le total **à partir de ce champ** au lieu de relire le prix dans son catalogue. Tout ce qui vient du navigateur est modifiable : un champ caché, un attribut `disabled`, une validation JavaScript ne sont **pas** des contrôles de sécurité (CWE-602, *client-side enforcement of server-side security*).

Correctif : le client n'envoie que l'**identifiant** du produit et la **quantité** ; le serveur relit le prix en base, recalcule le total et refuse les quantités incohérentes. Côté détection, une alerte sur « montant facturé ≠ prix catalogue » aurait signalé l'abus immédiatement.

En mission réelle, on prouve ce type de faille sur un environnement de recette ou avec une commande annulée immédiatement, **avec l'accord écrit** du client.
