# syntax=docker/dockerfile:1.7
# Image unique du monorepo, deux cibles : « api » et « web ».
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# ---- Dépendances (couche mise en cache tant que les manifests ne changent pas)
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
COPY packages/content-sync/package.json packages/content-sync/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# ---- Sources
FROM deps AS source
COPY . .

# ---- API (Fastify). Écoute sur 0.0.0.0 DANS le conteneur uniquement ; aucun port publié sur l'hôte.
FROM source AS api
ENV MJH_IN_CONTAINER=1 MJH_API_HOST=0.0.0.0 MJH_API_PORT=4000 MJH_DB_PATH=/data/monjeuhack.db
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4000
CMD ["sh", "-c", "pnpm --filter @mjh/db migrate && pnpm --filter @mjh/content-sync sync && pnpm --filter @mjh/api start"]

# ---- Web (Next.js) : les rewrites /api/* sont figées au build, d'où l'ARG.
FROM source AS web-build
ARG MJH_API_URL=http://api:4000
ENV MJH_API_URL=$MJH_API_URL
RUN pnpm --filter @mjh/web build

FROM base AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
