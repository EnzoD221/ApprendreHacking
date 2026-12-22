### Pourquoi le port 22 n'est pas une évidence
Déplacer SSH sur 2222 n'est **pas** une mesure de sécurité (le scan le trouve en quelques secondes), mais ça réduit le bruit des bots. Pour t'y connecter :
- `ssh -p 2222 user@10.10.20.9` (et `scp -P 2222` avec un **P majuscule**, erreur classique).
- Dans un `~/.ssh/config` : `Port 2222`.

Le `22/tcp filtered` de `10.10.20.1` et le `22/tcp OpenSSH 4.3` de `10.10.20.12` sont deux impasses différentes : un port filtré par le routeur, et un leurre.
