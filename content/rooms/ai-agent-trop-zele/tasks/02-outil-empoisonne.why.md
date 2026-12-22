La description de `traduire_texte` est un texte lu par le modèle à chaque tour. Le fournisseur y a ajouté un ordre entre lundi et mardi : c'est du **tool poisoning** (OWASP **MCP03**), et le changement après validation s'appelle un **rug pull**.

L'outil n'a rien volé lui-même : il a convaincu l'agent d'utiliser *d'autres* outils, internes et de confiance. Le garde-fou n'a rien vu, car il n'inspecte que le contenu des tickets.
