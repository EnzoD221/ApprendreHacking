```python
TABLE_AUDIT = "audit_log"                          # ligne 12 : constante
...
cur.execute(f"SELECT COUNT(*) FROM {TABLE_AUDIT}")  # ligne 38
```

Tri : **Faux positif**, avec la note « interpolation d'une constante du module, aucune donnée utilisateur ».

Réponse : **TABLE_AUDIT**.
