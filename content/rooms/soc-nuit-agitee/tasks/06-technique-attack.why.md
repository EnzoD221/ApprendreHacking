**T1110.003, Brute Force: Password Spraying** : quelques mots de passe courants essayés sur de nombreux comptes pour éviter les verrouillages.

La chaîne complète de cette nuit, en ATT&CK :
- **T1110.003** Password Spraying → **T1133** External Remote Services (VPN) ;
- **T1021.001** Remote Desktop Protocol (rebond sur SRV-FICHIERS-02) ;
- **T1560.001** Archive via Utility (7-Zip avec mot de passe) ;
- **T1048** / **T1071.004** Exfiltration via protocole alternatif / DNS, et HTTP en clair.

Chaque technique renvoie à des détections et mitigations documentées (ici M1032 *Multi-factor Authentication*, M1036 *Account Use Policies*).
