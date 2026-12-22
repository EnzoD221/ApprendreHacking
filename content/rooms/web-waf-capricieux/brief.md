## Défi guidé : le WAF capricieux

Suite de la mission Acme Logistique. La cartographie a confirmé qu'**InvoiceHub** est exposé sur `https://10.10.20.9:8443`.

L'équipe de dev affirme : *« Le téléchargement de factures est sûr, on a un WAF devant (ShieldGate) qui bloque les attaques de type path traversal. »*

Ton objectif : **prouver ou infirmer** cette affirmation, avec une preuve reproductible, puis proposer le correctif.

### Ce que tu as
- L'onglet **Console Web** (à droite) : un client HTTP brut. Tu tapes la *cible* exactement comme elle partira sur le réseau (chemin + paramètres), sans encodage automatique. C'est une version simplifiée du *Repeater* de Burp.
- Le **décodeur** sous la console (URL / Base64) pour préparer tes payloads.
- Le journal des blocages du WAF, mis à jour en direct.

### Règles d'engagement
- Cible autorisée : **uniquement** `https://10.10.20.9:8443`. La console refuse tout autre hôte (et le note comme une sortie de scope).
- Le ticket demande le **secret applicatif** (`/etc/app/secrets.conf`) : lire `/etc/passwd` prouve la faille mais ne répond pas au besoin.
- « Pas d'exploit prouvé, pas de rapport » : ta requête finale sera **rejouée** automatiquement.
