Ouvre `scan-1_top1000.nmap`. Un hôte semble avoir **1000 ports ouverts**. Avant de t'emballer, regarde la colonne `SERVICE`.

**Rappel :** `tcpwrapped` signifie que Nmap a obtenu un *handshake* TCP complet (SYN → SYN/ACK → ACK), mais que la connexion a été fermée **avant** l'envoi de la moindre bannière.

**Question :** quelle est l'adresse IP de l'hôte qui répond `tcpwrapped` sur tous ses ports ?
