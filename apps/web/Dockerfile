# Build context is the repository root: docker build -f apps/web/Dockerfile .

FROM node:24-alpine AS build
COPY --from=ghcr.io/pnpm/pnpm:12-alpine /opt/pnpm /opt/pnpm
RUN for bin in pnpm pnpx; do ln -s "/opt/pnpm/$bin" "/usr/local/bin/$bin"; done
ENV HUSKY=0
WORKDIR /usr/src/app
COPY . .
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile
RUN pnpm --filter @diamomd/web build

FROM caddy:2-alpine AS runtime
RUN apk upgrade --no-cache
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /usr/src/app/apps/web/dist /srv
