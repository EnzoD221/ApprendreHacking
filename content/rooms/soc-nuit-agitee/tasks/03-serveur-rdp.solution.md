Source `windows-security.jsonl` :

```
source.ip:10.8.0.57 AND event.code:4624 | table @timestamp, host.name, user.name, winlog.logon.type
```

→ `2026-12-14T23:52:31Z`, **SRV-FICHIERS-02**, `j.moreau`, type `10`.

Pour la suite : `host.name:SRV-FICHIERS-02 AND user.name:j.moreau AND event.code:4688 | table @timestamp, process.command_line`.

Réponse : **SRV-FICHIERS-02**.
