Source `vpn-auth.jsonl`, requête :

```
event.outcome:failure | stats count, dc(user.name) by source.ip | sort -count
```

| source.ip | count | dc(user.name) |
|---|---|---|
| 203.0.113.250 | 160 | 1 |
| 198.51.100.23 | 134 | 45 |

Vérification : `source.ip:203.0.113.250 | stats count by user.name, user_agent.original` → uniquement `svc-backup` / `backup-agent/2.1` (faux positif).

Réponse : **198.51.100.23**.
