**Mission WEB-2026-031 : audit de la boutique ShopLite**

*ShopLite* (entreprise fictive) lance la version 3.2 de sa boutique et de son API mobile. Le responsable sécurité te confie un audit en **boîte grise** : tu disposes d'un **compte client de test** et tu dois vérifier que les clients ne peuvent ni voir les données des autres, ni modifier ce qu'ils paient.

**Ton outil : le proxy HTTP du cockpit** (onglet de droite), un émulateur de proxy d'interception façon Burp Suite :

- **Navigateur** : une vue simplifiée du site ; chaque clic passe par le proxy ;
- **Interception** : quand elle est activée, la requête s'arrête avant d'être envoyée, tu peux la modifier puis la transmettre ;
- **Historique** : toutes les requêtes et réponses ;
- **Repeater** : rejouer une requête à la main ;
- **Intruder** : faire varier automatiquement une partie de la requête.

Compte de test : `camille.martin@exemple.lab` / `Demo2026!`

> Tout est simulé dans l'API locale : aucune requête ne quitte ton poste. `pay.shop.lab` est **hors périmètre** : le proxy bloquera et journalisera toute tentative.

Les failles trouvées se consignent dans l'onglet **Rapport** (notation CVSS 4.0, export Markdown).
