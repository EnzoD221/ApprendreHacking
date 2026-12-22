Pour corriger une vulnérabilité, le client doit pouvoir **la reproduire, connaître sa gravité et savoir quoi changer**.

Vecteur attendu (ou proche) : `CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N` → **9.3 (Critique)**. Avec `VA:H` (une requête peut aussi supprimer ou verrouiller des tables), le score reste 9.3.

Un bon finding contient : un titre explicite, l'actif précis (`app.py:24`, route `/api/demandes`), la preuve (requête et extrait de code), l'impact métier (données RH de tous les salariés), une correction concrète (requête paramétrée, exemple de code) et les références (CWE-89, OWASP A03:2021). L'export Markdown du rapport se partage tel quel avec l'équipe de développement.
