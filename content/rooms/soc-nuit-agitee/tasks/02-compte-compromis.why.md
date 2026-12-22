Après 134 échecs, l'attaquant obtient **un succès** à 23:41:07 sur `j.moreau` : un mot de passe faible et prévisible a suffi, faute de MFA.

Note le champ `vpn.assigned_ip` (10.8.0.57) : c'est l'adresse **interne** que l'attaquant utilise désormais. Elle sert de pivot pour suivre son activité dans les journaux Windows (tâche suivante).

Actions immédiates d'un SOC : désactiver le compte, révoquer les sessions VPN et les jetons, réinitialiser le mot de passe, puis rechercher la même IP sur les autres services exposés (messagerie, SSO).
