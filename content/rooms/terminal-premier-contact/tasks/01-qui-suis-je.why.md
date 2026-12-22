`whoami` donne le nom, `id` donne l'UID, le GID et les groupes : c'est ce qui détermine tes droits réels.

L'AttackBox tourne volontairement **sans root**, **sans capacités Linux** (`cap_drop: ALL`) et avec `no-new-privileges` : c'est le **principe de moindre privilège**. Une erreur de manipulation (un `rm` de trop, un outil mal configuré) a ainsi un impact limité.

Conséquence pratique : certains outils changent de comportement sans privilèges (par exemple `nmap -sS` devient impossible, on utilise `-sT`). Savoir *pourquoi* une commande échoue fait partie du métier.
