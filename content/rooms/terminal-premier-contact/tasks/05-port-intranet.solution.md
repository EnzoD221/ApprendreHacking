```bash
getent hosts intranet.lab             # 172.30.66.20
nmap -sT 172.30.66.20                 # 1000 ports courants
nmap -sT -p- --min-rate 1000 172.30.66.20
# PORT     STATE SERVICE
# 8080/tcp open  http-proxy
```

Réponse : **8080**.
