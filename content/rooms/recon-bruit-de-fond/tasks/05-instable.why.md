### Un port qui « disparaît » n'est pas forcément fermé
`9100/tcp` passe de `open` à `filtered` : aucune réponse (ni SYN/ACK, ni RST). Causes fréquentes :
- service **instable** ou redémarré (les imprimantes adorent ça) ;
- **rate-limiting / IPS** qui commence à filtrer après un premier scan agressif ;
- règle de pare-feu dynamique.

**Bonne pratique :** ne jamais conclure sur un seul scan. On relance plus lentement (`-T2`, `--max-retries 3`) et on note dans le rapport : « service intermittent, état non stable sur la fenêtre d'audit ».
