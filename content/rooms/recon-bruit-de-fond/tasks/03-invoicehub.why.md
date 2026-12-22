### Services sur ports non standards
`8443/tcp ssl/http nginx` avec `http-title: InvoiceHub - Connexion` et un certificat `CN=invoicehub.acme-logistique.local` : ces trois éléments concordent.

Deux pièges à éviter :
- Un `--top-ports 100` aurait raté 8443 et 2222 selon la configuration. En mission réelle, on finit **toujours** par un `-p-` (sur le périmètre autorisé !).
- `8080` sur `10.10.20.12` affiche aussi une interface web, mais c'est le honeypot.

Le **titre HTTP** et le **certificat TLS** sont souvent plus fiables que le numéro de port pour identifier une application.
