Le code **401** porte sur la preuve d'identité, le **403** sur les droits. L'en-tête `WWW-Authenticate` et le corps précisent ici `jeton_expire` : le jeton est authentique, seule sa date pose problème.

Côté défense, ce détail aide l'utilisateur légitime. Il reste acceptable parce qu'il n'apparaît que pour un jeton dont la signature est correcte.
