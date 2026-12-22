`notifier.js` contient `API_TOKEN = 'mjh_live_…'` : préfixe *live*, valeur aléatoire, **utilisé** dans l'en-tête `Authorization` d'un appel sortant. C'est un vrai positif : quiconque lit le dépôt (ou son historique Git) peut appeler l'API de notification au nom de l'entreprise.

`settings_example.py` est un **modèle** de configuration avec des valeurs factices (`changeme`) : faux positif, à condition que le vrai `settings.py` soit bien exclu du dépôt (`.gitignore`) et lise ses valeurs dans l'environnement.

Remédiation d'un secret publié : le **révoquer et le régénérer** (le supprimer du code ne suffit pas, l'historique Git le conserve), puis le lire depuis l'environnement ou un coffre-fort de secrets. Des outils comme gitleaks ou trufflehog le détectent dès le commit.
