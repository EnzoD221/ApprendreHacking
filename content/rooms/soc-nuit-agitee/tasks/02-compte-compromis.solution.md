```
source.ip:198.51.100.23 AND event.outcome:success | table @timestamp, user.name, vpn.assigned_ip
```

| @timestamp | user.name | vpn.assigned_ip |
|---|---|---|
| 2026-12-14T23:41:07.000Z | j.moreau | 10.8.0.57 |

Réponse : **j.moreau**.
