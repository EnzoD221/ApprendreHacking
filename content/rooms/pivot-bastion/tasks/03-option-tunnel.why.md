Avec `-L port:destination:port`, ton client ouvre un port sur ton poste et le bastion établit la connexion vers la destination. Le nom de la destination est résolu **par le bastion**, ce qui permet d'utiliser un nom interne.

La redirection la plus étroite est la meilleure : `-L` ouvre un passage vers un seul service, `-D` vers tout ce que le bastion accepte.
