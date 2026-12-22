Le service répondait en 1,4 s pendant une sauvegarde. La sonde, réglée sur 1 s, l'a cru bloqué et le superviseur l'a tué. **C'est donc la protection qui a causé la panne.**

Corrections : allonger le délai et le nombre d'échecs tolérés, séparer la sonde de vivacité (redémarrer) de la sonde de disponibilité (retirer du trafic), déplacer la sauvegarde.
