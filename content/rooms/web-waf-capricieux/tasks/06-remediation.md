Il reste à proposer le correctif. Bloquer `%252e` dans le WAF serait une **rustine** (il existe d'autres encodages : UTF-8 overlong, `..%c0%af`, backslash sous Windows…).

Le vrai correctif est **dans le code** :
1. décoder **une seule fois** ;
2. **canonicaliser** le chemin (résoudre `.`, `..` et les liens) ;
3. vérifier que le chemin obtenu **commence bien** par le dossier autorisé ;
4. mieux encore : ne jamais accepter de chemin, seulement un **identifiant** de facture (liste blanche).

**Question :** en Node.js, quelle fonction du module `path` transforme `"/var/www/invoices/" + "../../etc/app/secrets.conf"` en chemin absolu canonique, pour pouvoir vérifier son préfixe ? (format `module.fonction`)
