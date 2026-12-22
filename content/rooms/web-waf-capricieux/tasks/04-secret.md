Tu as un contournement. Les factures sont lues depuis `/var/www/invoicehub/invoices/`.

Construis la requête qui remonte jusqu'à la racine puis lit `/etc/app/secrets.conf`.

> Attention aux impasses : certaines chaînes sont bloquées **même encodées une fois** (règle `SG-LFI-003`). Lis bien tes réponses.

**Question :** quelle est la valeur du flag contenu dans le fichier de secrets ?
