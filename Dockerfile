FROM node:22-bookworm-slim AS workspace
WORKDIR /workspace
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* && chown node:node /workspace
USER node
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/api/package.json apps/api/
COPY --chown=node:node apps/web/package.json apps/web/
COPY --chown=node:node apps/mobile/package.json apps/mobile/
COPY --chown=node:node packages/contracts/package.json packages/contracts/
COPY --chown=node:node packages/client-core/package.json packages/client-core/
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 \
    npm ci --include-workspace-root --workspace @sptm/api --workspace @sptm/web --no-audit --no-fund
COPY --chown=node:node tsconfig.json ./
COPY --chown=node:node packages/ packages/

FROM workspace AS api
RUN mkdir -m 700 /workspace/keys
COPY --chown=node:node prisma/ prisma/
RUN npm run db:generate
COPY --chown=node:node apps/api/ apps/api/
CMD ["npm", "run", "dev:api"]

FROM workspace AS web
COPY --chown=node:node apps/web/ apps/web/
CMD ["npm", "run", "dev", "-w", "@sptm/web", "--", "--host", "0.0.0.0"]
