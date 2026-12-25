FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY backend/package.json backend/

FROM base AS dependencies
RUN npm ci -w backend --ignore-scripts --no-audit --no-fund
COPY prisma.config.js ./
COPY backend/prisma backend/prisma
RUN npm run db:generate

FROM dependencies AS migrate
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM dependencies AS build
COPY api-schemas.js evaluate-response.js ./
COPY backend backend
RUN npm run build:backend

FROM base AS runtime
ENV NODE_ENV=production BIND_HOST=0.0.0.0 PORT=3000
RUN npm ci -w backend --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund \
    && npm cache clean --force
COPY --from=build /app/node_modules/.prisma/client node_modules/.prisma/client
COPY --from=build /app/backend/dist backend/dist
USER node
EXPOSE 3000
CMD ["node", "backend/dist/main.js"]
