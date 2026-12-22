```bash
echo "$NEUF" | cut -d. -f2 | tr '_-' '/+' | base64 -d 2>/dev/null | jq '.exp - .iat'
```

Réponse : **120**.
