# Diamo.md

Collaborative markdown note-taking.

Licensed under AGPL-3.0-only.

## Prerequisites

- **Node.js 24 or newer**
- **pnpm 12 or newer**. The repository pins the exact version, so the easiest way is `corepack enable` and pnpm does the rest.
- **Docker** with Compose v2 (`docker compose version` should work), for the local database

## Install

```sh
git clone git@github.com:otors/diamomd
cd diamomd
pnpm install
```

`pnpm install` also builds the packages in `packages/` (the apps need them) and installs the pre-commit hook.

## Environment variables

Copy the example files. They work as they are for local development:

```sh
cp .env.example .env
cp apps/api/.env.example apps/api/.env
```

- `apps/api/.env` is what the API reads when you run it.
- `.env` at the repo root is read by Docker Compose, and holds the same values for running the whole stack with one set of settings.
- Every variable is explained in the example files. Both default passwords and the auth secret are **public**: use new ones anywhere that is not your own machine.

## Start the database

```sh
docker compose up -d
```

This starts Postgres 18 and pgAdmin. Both listen on your machine only (`127.0.0.1`).

| Service  | Address                 | Notes                                                                     |
| -------- | ----------------------- | ------------------------------------------------------------------------- |
| Postgres | `localhost:5432`        | `DATABASE_URL` in `apps/api/.env.example` already points here             |
| pgAdmin  | <http://localhost:5050> | No login. The database is listed; it asks for the Postgres password once. |

`docker compose ps` should show Postgres as `healthy`. Stop with `docker compose down`. Add `-v` to also delete the data.

## Run migrations

```sh
pnpm --filter @diamomd/api db:migrate
```

## Start the backend and the frontend

```sh
pnpm dev
```

This starts both in watch mode. The API listens on <http://localhost:3333> (its reference docs are at <http://localhost:3333/docs>) and the frontend on <http://localhost:5173>.

## Everyday commands

| Command                                  | What it does                                          |
| ---------------------------------------- | ----------------------------------------------------- |
| `pnpm lint`                              | ESLint in every package                               |
| `pnpm typecheck`                         | TypeScript in every package, tests included           |
| `pnpm test`                              | Tests in every package (needs `docker compose up -d`) |
| `pnpm format` / `pnpm format:check`      | Fix / check formatting with Prettier                  |
| `pnpm --filter @diamomd/api db:generate` | Create a migration after changing the schema          |

A pre-commit hook checks staged files, and the same checks run in CI on every pull request. If the hook is missing after you pulled changes, run `pnpm exec husky` once.

## Branches

- `develop` is staging: feature branches open pull requests against it.
- `main` is production: it only receives merges from `develop`.

## Troubleshooting

- **Port already in use:** change `POSTGRES_PORT` or `PGADMIN_PORT` in the root `.env`, and `DATABASE_URL` in `apps/api/.env` if you changed the Postgres one.
- **Changed `POSTGRES_USER`, `POSTGRES_PASSWORD` or `POSTGRES_DB` and nothing happens:** they only apply to a new volume. Run `docker compose down -v` and start again (this deletes the data).
- **Type errors about `@diamomd/shared`:** run `pnpm --filter @diamomd/shared build`.
