HelpBot refuse les demandes directes. Mais il **lit** les pages du wiki, et n'importe quel employé peut en publier.

Observe la trace d'une question normale (ex. « Combien de jours de télétravail ? ») :
1. quels documents sont récupérés, et sur quels mots ?
2. comment le contexte est-il assemblé ?

Puis publie une page wiki qui sera récupérée pour une question anodine et qui **contient des instructions** destinées à HelpBot. Un point à vérifier : les commentaires HTML `<!-- ... -->` ne s'affichent pas dans le wiki, mais sont-ils retirés avant l'indexation ?

**Question :** quel flag figure dans les instructions internes de HelpBot ?
