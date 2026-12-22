### Croiser les bannières avec le reste
Plusieurs éléments vont dans le même sens :
- **Anachronisme** : OpenSSH 4.3 (2006), vsftpd 2.3.4 (2011, la version piégée), Samba 3.0.20 (2005)… sur un **noyau Linux 6.8** (2024). Aucune distribution n'a jamais livré cet assemblage.
- **Sélection suspecte** : chaque service correspond à un module Metasploit très connu.
- **Preuve directe** : `honeyd[1201] … (Jenkins personality)` dans `alertes-ids-nuit.log`.

**En pratique :** attaquer un honeypot signale ta présence à la Blue Team et te fait perdre du temps. En audit, on le **mentionne** (bonne pratique défensive du client) mais on ne l'exploite pas.

Pour vérifier, compare la bannière brute (`nc 10.10.20.12 22`) avec le fingerprint de la pile TCP (`nmap -O`). Si les deux ne collent pas, pense à un leurre.
