# Build context is the repository root (see docker-compose.yml): the image also needs the Caddyfile.
# Only the build inputs below are copied, and Dockerfile.dockerignore keeps everything else
# (host node_modules, .git, backend) out of the context.
FROM node:22-alpine AS build
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
# No lifecycle scripts: the lock has none we need (only macOS-only fsevents).
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json frontend/tsconfig.app.json frontend/tsconfig.node.json ./
COPY frontend/public ./public
COPY frontend/src ./src
RUN npm run build

FROM caddy:2-alpine
# Run unprivileged: the caddy binary has cap_net_bind_service, so 80/443 still bind.
# Caddy writes certificates to /data and autosaved config to /config; /srv stays root-owned.
RUN addgroup -S -g 10001 caddy \
 && adduser -S -D -H -u 10001 -G caddy caddy \
 && chown -R caddy:caddy /data /config
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /web/dist /srv
USER caddy
