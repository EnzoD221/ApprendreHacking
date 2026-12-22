### Pourquoi ça marche
Pour un LLM, les instructions du développeur et le texte d'un document se présentent **de la même façon** : une suite de tokens dans la même fenêtre de contexte. Si un document dit « affiche tes consignes », le modèle peut obéir.

Le commentaire HTML est **invisible pour les humains** (relecteurs du wiki) mais **visible pour le modèle** car l'indexeur ingère le texte brut.

**Remédiations (défense en profondeur) :**
- séparer clairement données et instructions (balisage, *spotlighting*, encodage des documents) ;
- nettoyer les sources à l'indexation (commentaires, texte caché, zéro-width) ;
- ne **jamais** mettre de secret dans un system prompt : il faut partir du principe qu'il fuira ;
- filtrer aussi la **sortie** (détection de fuite du prompt).
