# syntax=docker/dockerfile:1.7
# Cible pédagogique « statut.lab » (Phase 5). Contexte de construction : labs/ (voir docker-compose.yml).
# Démarrée uniquement par l'API du cockpit, avec les limites définies dans apps/api/src/services/lab-images.ts.
FROM node:24-alpine
WORKDIR /srv
COPY targets/common/ ./common/
COPY targets/statut/server.mjs ./statut/server.mjs
USER 65534:65534
EXPOSE 8088 8081
LABEL monjeuhack.managed="true" monjeuhack.image="lab-statut"
CMD ["node", "--max-old-space-size=48", "statut/server.mjs"]
