Sous Unix, un fichier dont le nom commence par un point (`.bashrc`, `.ssh/`, `.ticket-0042.txt`) est simplement **masqué de l'affichage par défaut**. Ce n'est en rien une protection : `ls -a` ou `ls -la` les liste, et n'importe quel outil peut les lire si les permissions le permettent.

En audit comme en analyse d'incident, les fichiers « cachés » sont un des premiers endroits à regarder : configurations, historiques de commandes (`.bash_history`), clés (`.ssh/`), traces laissées par un attaquant.
