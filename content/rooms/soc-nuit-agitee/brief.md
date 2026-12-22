**Ticket SOC-2026-4471 : alerte « échecs VPN en masse » (priorité haute)**

Tu es analyste N2 au SOC d'*Héliodore Assurances* (entreprise fictive). Pendant la nuit du **14 au 15 décembre 2026**, la passerelle VPN a levé une alerte sur un pic d'échecs d'authentification. L'astreinte a exporté pour toi :

- les journaux **VPN** (`vpn-auth.jsonl`) et **Windows** (`windows-security.jsonl`), indexés dans l'onglet **SIEM** ;
- une **capture réseau** du serveur de fichiers RH, ouverte dans l'onglet **Analyseur PCAP**.

Ton objectif : dire si l'alerte est fondée, identifier le compte compromis, reconstituer ce qu'a fait l'attaquant et **prouver** ce qui a quitté le réseau.

> Ne conclus pas trop vite : la nuit, les comptes de service et les scripts planifiés font aussi beaucoup de bruit.

**Aide-mémoire SIEM** : `champ:valeur`, `AND` / `OR` / `NOT`, jokers `*`, puis des commandes après `|` : `stats count by champ`, `stats count, dc(champ) by champ`, `sort -count`, `where count > 10`, `table champ1, champ2`, `head 20`.
**Aide-mémoire PCAP** (syntaxe Wireshark) : `dns`, `http`, `ip.addr == 10.20.4.15`, `tcp.port == 80`, `dns.qry.name contains "x"`, `&&`, `||`, `!`.
