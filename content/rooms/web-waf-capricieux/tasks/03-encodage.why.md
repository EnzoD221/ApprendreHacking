### Le double décodage
`%252e` → (décodage n°1, framework) → `%2e` → (décodage n°2, code « legacy » de l'app) → `.`

Le WAF ne voit que `%252e%252e%252f`, qui ne correspond à aucune de ses signatures. L'application, elle, finit par manipuler `../`.

On rencontre souvent ce défaut : décodage dans un middleware puis dans le code métier, `urldecode()` appelé deux fois en PHP, reverse-proxy qui normalise différemment du backend (CWE-174 *Double Decoding of the Same Data*).
