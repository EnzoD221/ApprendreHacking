Tu avais déjà prouvé la faille à la main dans le Repeater. L'Intruder sert ensuite à l'automatiser, dans la limite des règles d'engagement (ici, 300 requêtes maximum). Garde cet ordre : **une preuve à la main, puis l'automatisation**.

Pour repérer la bonne réponse, trie par **code** (un `404` correspond à une commande inexistante), puis par **taille** (une réponse plus longue contient un champ de plus). Tu peux aussi chercher un mot comme `internal_note` ou `fraud` avec le champ Grep (« Grep - Match » dans Burp).

Côté impact, l'énumération prouve que **toute la base de commandes** est lisible, notes internes comprises. Le client a donc une fuite de données à notifier (RGPD, article 33).
