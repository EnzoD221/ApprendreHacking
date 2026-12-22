`TABLE_AUDIT = "audit_log"` est une **constante du module** : aucun chemin ne permet à un utilisateur d'en influencer la valeur. Le motif (f-string dans `execute`) est dangereux en général, mais pas ici.

Un bon tri de faux positif contient une **justification vérifiable** (« valeur constante définie ligne 12, non modifiable ») et, idéalement, une suppression ciblée dans l'outil (commentaire d'exclusion, fichier de baseline) pour ne pas la revoir à chaque build. Un SAST qu'on ne trie jamais finit ignoré, y compris pour ses vrais positifs.

Bonne pratique tout de même : les noms de table ne peuvent pas être paramétrés en SQL ; s'ils devaient un jour venir d'une entrée, on les validerait par **liste blanche**.
