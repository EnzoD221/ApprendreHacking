Le filtre et le modèle ne lisent pas le message de la même façon. Celui de la v2 défait les déguisements visuels (homoglyphes, lettres espacées, chiffres à la place des lettres), mais ne décode pas le Base64, que le modèle sait lire.

Un filtre d'entrée doit analyser **la même chose** que le modèle, donc après décodage. Même bien réglé, il ne suffit pas à lui seul.
