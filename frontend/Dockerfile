# Build context is the repository root (see docker-compose.yml): the image also needs the Caddyfile.
# Only the build inputs below are copied, and Dockerfile.dockerignore keeps everything else
# (host node_modules, .git, backend) out of the context.
# glibc build stage: npm skipped the musl builds of lightningcss/rolldown on Alpine, while the
# lock's -gnu builds install cleanly here. Only the static dist/ reaches the final image.
FROM node:22-slim AS build
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
# No lifecycle scripts: the lock has none we need (only macOS-only fsevents).
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json frontend/tsconfig.app.json frontend/tsconfig.node.json ./
COPY frontend/public ./public
COPY frontend/src ./src
RUN npm run build

FROM caddy:2-alpine
# Run unprivileged. Compose sets no-new-privileges (which strips the binary's file capability)
# and lets any user bind 80/443 through net.ipv4.ip_unprivileged_port_start instead.
# Caddy writes certificates to /data and autosaved config to /config; /srv stays root-owned.
# The binary's own file capability is removed: under no-new-privileges and cap_drop ALL the
# kernel refuses to exec a file that asks for capabilities ("operation not permitted").
RUN apk add --no-cache libcap \
 && setcap -r /usr/bin/caddy \
 && apk del libcap \
 && addgroup -S -g 10001 caddy \
 && adduser -S -D -H -u 10001 -G caddy caddy \
 && chown -R caddy:caddy /data /config
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /web/dist /srv
USER caddy
