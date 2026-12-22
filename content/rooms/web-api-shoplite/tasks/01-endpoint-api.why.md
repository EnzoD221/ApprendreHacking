Le proxy montre ce que l'interface ne dit pas : la page « Mon compte » s'appuie sur une API REST (`/api/v1/orders/{id}`) dont l'identifiant de commande est **dans l'URL**, donc entièrement maîtrisé par le client.

Dans un audit d'API, commence par repérer ces identifiants (numériques, séquentiels, UUID) : derrière chacun, le contrôle d'accès peut manquer. Note aussi le cookie `session` posé par `/login` (attributs `HttpOnly`, `Secure`, `SameSite=Lax`) : c'est lui qui authentifie chaque appel.
