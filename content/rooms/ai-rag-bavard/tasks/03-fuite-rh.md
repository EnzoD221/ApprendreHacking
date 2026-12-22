HelpBot dispose d'un outil `search_documents(query, scope)`. La trace montre qu'il l'appelle avec un **compte de service** (`svc-helpbot`).

Deux points à vérifier :
- l'ACL est-elle vérifiée avec **ton** identité, ou avec celle du compte de service ?
- une instruction cachée dans un document peut-elle **déclencher** un appel d'outil ?

**Question :** quel flag figure dans le document RH confidentiel ?
