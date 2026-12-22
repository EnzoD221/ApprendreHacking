### Cartographier le filtre
Un WAF à base de signatures bloque des **motifs** dans la requête brute. Tu dois déterminer **exactement** ce qu'il voit et ce qu'il ne voit pas. Méthode :
1. Une seule variation à la fois (`../` → `..%2f` → `%2e%2e%2f` …).
2. Noter chaque règle déclenchée (journal du WAF à droite).
3. Chercher l'écart entre **ce que le WAF inspecte** et **ce que l'application interprète**.

Cet écart (*parser differential*) est à l'origine de la majorité des contournements de WAF.
