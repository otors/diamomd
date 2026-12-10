# Build context is the repository root: docker build -f apps/api/Dockerfile .

FROM node:24-alpine AS build
COPY --from=ghcr.io/pnpm/pnpm:12-alpine /opt/pnpm /opt/pnpm
RUN for bin in pnpm pnpx; do ln -s "/opt/pnpm/$bin" "/usr/local/bin/$bin"; done
ENV HUSKY=0
WORKDIR /usr/src/app
COPY . .
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile
RUN pnpm --filter @diamomd/api build
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
    pnpm --filter @diamomd/api deploy --store-dir /var/cache/pnpm --prod /prod/api

FROM node:24-alpine AS runtime
# The API never runs a package manager, and npm's bundled dependencies are where the base image's CVEs are.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /prod/api .
USER node
EXPOSE 3333
CMD ["node", "dist/server.js"]
