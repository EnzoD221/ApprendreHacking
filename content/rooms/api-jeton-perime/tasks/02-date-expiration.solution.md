```bash
echo "$JETON" | cut -d. -f2 | tr '_-' '/+' | base64 -d 2>/dev/null; echo
date -u -d @1796061600 +%F
```

Réponse : **2026-11-30**.
