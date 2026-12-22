`svc-sauvegarde` appartient à un groupe qui a le droit de **réplication** (DCSync) sur le domaine : son mot de passe vaut celui de tous les comptes. `svc-sql` n'administre que son serveur SQL, sans suite.

On fixe donc les priorités d'après le **chemin** ouvert, pas d'après le nombre d'alertes. Corrections : compte de service géré (gMSA), chiffrement AES, retrait du droit de réplication. Détection : événement 4769 avec un chiffrement RC4 inhabituel (MITRE **T1558.003**).
