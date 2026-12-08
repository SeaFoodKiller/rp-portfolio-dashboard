# Multi-stage build for the independent ReportPortal Quality Intelligence Suite (React UI + read-only BFF).
# Build context: repository root.
# Offline/air-gapped builds can mirror the base image via: --build-arg NODE_IMAGE=<private-registry>/node:22-alpine

ARG NODE_IMAGE=public.ecr.aws/docker/library/node:22-alpine

FROM ${NODE_IMAGE} AS ui-build
WORKDIR /src/prototype
COPY prototype/package.json prototype/package-lock.json ./
RUN npm ci
COPY fixtures/acceptance_fixtures.json /src/fixtures/acceptance_fixtures.json
COPY prototype/index.html prototype/tsconfig.json prototype/vite.config.ts ./
COPY prototype/src ./src
RUN npm run build

FROM ${NODE_IMAGE} AS bff-build
WORKDIR /src
COPY prototype/src/domain ./prototype/src/domain
COPY prototype/src/data/rpLinks.ts ./prototype/src/data/rpLinks.ts
WORKDIR /src/bff
COPY bff/package.json bff/package-lock.json ./
RUN npm ci
COPY bff/tsconfig.json ./
COPY bff/src ./src
RUN npm run build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=8090 \
    HOST=0.0.0.0 \
    PORTFOLIO_BASE_PATH=/portfolio \
    STATIC_DIR=/app/public \
    RP_API_BASE_PATH=/api \
    CACHE_TTL_MS=0

WORKDIR /app
COPY --from=bff-build /src/bff/dist/index.mjs /app/dist/index.mjs
COPY --from=ui-build /src/prototype/dist /app/public

USER node
EXPOSE 8090
CMD ["node", "/app/dist/index.mjs"]
