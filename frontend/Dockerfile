FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/
RUN npm ci -w frontend --ignore-scripts --no-audit --no-fund
COPY api-schemas.js evaluate-response.js ./
COPY frontend frontend
RUN npm run build:frontend

FROM nginxinc/nginx-unprivileged:1.28-alpine
ENV BACKEND_ADDRESS=backend:3000 NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY frontend/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/frontend/dist/ /usr/share/nginx/html/
EXPOSE 8080
