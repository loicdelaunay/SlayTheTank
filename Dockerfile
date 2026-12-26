# syntax=docker/dockerfile:1
# Angle Mort : serveur de jeu et site construit, dans une seule image.
# Construction : docker build -t angle-mort .   Configuration : deploy/.env.example

FROM node:22-trixie-slim AS manifests
WORKDIR /app
# Seulement les manifestes : tant qu'ils ne changent pas, Docker réutilise les dépendances installées.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY tools/assets/package.json tools/assets/

# Construit le site (Vite) et le serveur (esbuild).
FROM manifests AS build
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
      --workspace=@angle-mort/engine --workspace=@angle-mort/server --workspace=@angle-mort/web
COPY packages/engine packages/engine
COPY apps/server apps/server
COPY apps/web apps/web
RUN npm run build

# Dépendances d'exécution du serveur seul.
FROM manifests AS deps
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts --no-audit --no-fund --omit=dev --workspace=@angle-mort/server

FROM node:22-trixie-slim AS runtime
ARG REVISION=inconnue
LABEL org.opencontainers.image.title="Angle Mort" org.opencontainers.image.revision="${REVISION}"
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
# Les fichiers appartiennent à root : le serveur, lancé sans privilèges, ne peut pas les modifier.
COPY --from=deps /app ./
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/server/dist/main.js"]
