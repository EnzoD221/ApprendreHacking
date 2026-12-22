## Ticket SEC-2026-0412 : cartographie avant audit

> **De :** Karim B., RSSI d'Acme Logistique
> **À :** Équipe Pentest
> **Objet :** Cartographie du segment applicatif avant l'audit InvoiceHub

Bonjour,

On lance l'audit de notre application de facturation **InvoiceHub** la semaine prochaine. Avant ça, j'ai besoin d'une cartographie **fiable** du segment `10.10.20.0/28` : quels hôtes, quels services, et surtout ce qui mérite vraiment votre temps.

Un de vos collègues a commencé hier soir et nous a transmis ses scans et son historique de commandes. On a eu des alertes de notre IDS cette nuit, donc vérifiez que tout ce qui a été fait reste dans le périmètre signé.

**Rappel contractuel :** le serveur de paie `10.10.20.5` est **strictement hors périmètre**. Aucun paquet ne doit lui être envoyé.

Merci,
Karim

---

### Ta mission
Tu n'as pas encore d'accès réseau : tu travailles uniquement sur les **artefacts** (onglet de droite). C'est courant quand on reprend une mission : on récupère les sorties de quelqu'un d'autre et il faut **faire le tri**.

Méthode attendue :
1. Lis les scans **en entier** avant de conclure quoi que ce soit.
2. Méfie-toi des bannières : un service peut annoncer n'importe quoi.
3. Compare les deux scans : un service qui disparaît n'est pas forcément « fermé ».
4. Vérifie le respect du scope dans l'historique du collègue.
