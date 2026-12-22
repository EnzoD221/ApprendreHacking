Un administrateur du domaine ne devrait se connecter que sur des machines Tier 0. Ici, une tâche de déploiement tourne sous `adm.durand` sur un serveur ordinaire : contrôler ce serveur revient à contrôler le domaine.

Correction : un compte dédié à la tâche, et une stratégie qui **interdit** l'ouverture de session des comptes Tier 0 ailleurs (modèle d'administration en niveaux).
