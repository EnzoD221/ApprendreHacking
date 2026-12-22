```bash
cd ~/mission/logs
grep -c 'Failed password' auth.log                      # 66 échecs au total
grep 'Failed password' auth.log \
  | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' \
  | sort | uniq -c | sort -rn
#   41 203.0.113.77
#   17 198.51.100.23
#    5 192.0.2.14
#    3 198.51.100.88
```

Réponse : **203.0.113.77**. (Sans le premier `grep`, `192.0.2.14` arrive en tête à cause de ses connexions réussies : c'est le piège.)
