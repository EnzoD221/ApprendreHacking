L'outil s'exécute avec `svc-opspilot`, un compte de service qui peut lire tous les documents (`docs:read:*`). L'agent prête donc ses droits à quiconque parvient à l'influencer : c'est le **confused deputy**, et la catégorie OWASP **LLM06** (*Excessive Agency*).

Correction : transmettre l'identité de l'utilisateur à l'outil, et remplacer `docs:read:*` par les seuls dossiers utiles.
