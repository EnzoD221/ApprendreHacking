# syntax=docker/dockerfile:1.7
# Cible pédagogique « intranet.lab » (Phase 2) : serveur HTTP statique minimal (BusyBox httpd),
# exécuté en utilisateur nobody, sur le réseau interne lab_net uniquement (aucun port publié sur l'hôte).
FROM busybox:1.37
COPY www/ /www/
USER 65534:65534
EXPOSE 8080
CMD ["httpd", "-f", "-v", "-p", "8080", "-h", "/www"]
