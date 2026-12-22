### Lire les en-têtes avant d'attaquer
`X-WAF: ShieldGate/1.4`, `Server: nginx/1.24.0`, `X-Powered-By: InvoiceHub/2.3.1` : trois informations obtenues sans effort. Connaître le WAF permet de chercher ses **règles connues** et ses contournements documentés au lieu de tirer à l'aveugle.

**Côté défense :** ces en-têtes de version sont une fuite d'information (*CWE-200*). En production, on les supprime (`server_tokens off;` dans nginx, `proxy_hide_header X-Powered-By;`).
