**Démarche**

1. Le dossier de départ `/var/www/invoicehub/invoices/` a 4 niveaux. Il faut donc au moins 4 remontées `../` pour atteindre la racine. Une remontée de plus ne change rien : on ne peut pas aller au-dessus de `/`.
2. Le WAF bloque `../`, ainsi que sa version encodée une fois. On encode donc deux fois le séparateur : chaque niveau s'écrit `..%252f`.
3. Le chemin cible `etc/app/secrets.conf` ne contient pas de mot bloqué : il peut rester en clair.
4. Requête dans la Console Web :

```
GET /download?file=..%252f..%252f..%252f..%252f..%252fetc/app/secrets.conf
```

5. La réponse contient la ligne `AUDIT_FLAG=...`.

**Réponse :** `MJH{d0ubl3_d3c0d3_byp4ss_w4f}`

> Si tu as obtenu une valeur depuis `/etc/passwd`, c'est le leurre : la faille est prouvée, mais le ticket demande le fichier de secrets.
