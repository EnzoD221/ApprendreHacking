1. **Revue SAST** → finding ligne 24 → **Vrai positif** → **Ajouter au rapport** : la vulnérabilité est créée avec la CWE, le code et la recommandation.
2. Onglet **Rapport** → ouvrir la vulnérabilité :
   - Titre : « Injection SQL sur /api/demandes (paramètre matricule) » ;
   - Étapes : `GET /api/demandes?matricule=' OR '1'='1` renvoie toutes les demandes ;
   - Calculateur : AV:N, AC:L, AT:N, PR:N, UI:N, VC:H, VI:H, VA:N, SC:N, SI:N, SA:N → **9.3 Critique** ;
   - **Enregistrer le finding**.
3. Copier le vecteur affiché et le soumettre :

`CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N`
