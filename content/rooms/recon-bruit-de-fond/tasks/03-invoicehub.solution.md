**Démarche**

1. Cherche le nom de l'application dans les scans. Sur `10.10.20.9`, le port `8443` renvoie `http-title: InvoiceHub - Connexion`.
2. Le certificat TLS du même port porte le nom `invoicehub.acme-logistique.local`, ce qui confirme l'identification.
3. La ligne 5 de l'historique du collègue (`curl -sk https://10.10.20.9:8443/`) montre qu'il avait trouvé la même chose.

**Réponse :** `10.10.20.9:8443`
