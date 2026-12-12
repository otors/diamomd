# Diamo.md

Collaborative markdown note-taking.

Licensed under AGPL-3.0-only.

## Prerequisites

- **Node.js 24 or newer**
- **pnpm 12 or newer**. The repository pins the exact version, so the easiest way is `corepack enable` and pnpm does the rest.
- **Docker** with Compose v2 (`docker compose version` should work), for the local database

Only want to run the app, not develop it? You need Docker alone: skip to [Run the whole app](#run-the-whole-app).

## Run the whole app

Everything runs in Docker: Postgres, the migrations, the API, and [Caddy](https://caddyserver.com), which serves the web app and the API together over HTTPS.

```sh
git clone git@github.com:otors/diamomd
cd diamomd
cp .env.example .env
```

In `.env`, set `BETTER_AUTH_SECRET` to a new value (`openssl rand -base64 32`) and change the passwords if this machine is reachable by others. Then:

```sh
docker compose up --build
```

Open <https://localhost>. Ports 80 and 443 on your machine must be free.

What happens on every `up`:

1. `postgres` starts and waits until it is healthy.
2. `migrate` applies the migrations that are not applied yet, then exits. If one fails, the API does not start; read why with `docker compose logs migrate`.
3. `api` starts. It is not published on any port: only Caddy reaches it.
4. `web` (Caddy) serves the built web app and forwards everything under `/api` to the API. The API reference docs are at <https://localhost/api/docs>.

After pulling new code, run `docker compose up --build` again. To also pick up security updates of the base images, run `docker compose build --pull` from time to time.

### Trust the local certificate (once)

For `localhost`, Caddy creates its own certificate authority and signs the site's certificate with it. Your browser warns about it until you trust that authority. Copy its root certificate out of the container:

```sh
docker compose cp web:/data/caddy/pki/authorities/local/root.crt caddy-root.crt
```

Then add `caddy-root.crt` to your system:

| System        | Command                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| Debian/Ubuntu | `sudo cp caddy-root.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates`             |
| Fedora        | `sudo cp caddy-root.crt /etc/pki/ca-trust/source/anchors/ && sudo update-ca-trust`                    |
| macOS         | `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain caddy-root.crt` |
| Windows       | `certutil -addstore -f "ROOT" caddy-root.crt` (in an administrator terminal)                          |

Quit the browser completely and open it again (in Chrome, `chrome://restart`). Browsers read the trust store when they start.

The authority lives in the `caddy_data` volume, so it survives restarts and rebuilds. Deleting that volume (for example with `docker compose down -v`, which also deletes the database) creates a new authority that you have to trust again.

Anyone who has the authority's files can make certificates your machine trusts for any website. Don't share the `caddy_data` volume or the files in it.

#### If the browser still warns

Go through these in order, and stop when the warning is gone.

1. **Check whether your system trusts it.** Run `curl -I https://localhost`. curl uses the system trust store:
   - If it works, the system trusts the authority. The problem is the browser: go to step 3.
   - If it fails with a certificate error, continue with step 2.

2. **Make sure you trusted the current authority.** If the volume was ever recreated, the file you imported is an old authority. Compare the two fingerprints:

   ```sh
   openssl x509 -in caddy-root.crt -noout -fingerprint -sha256
   docker compose exec web cat /data/caddy/pki/authorities/local/root.crt | openssl x509 -noout -fingerprint -sha256
   ```

   If they differ, copy the file again and repeat the steps above. To check which certificate Caddy is actually serving, run:

   ```sh
   openssl s_client -connect localhost:443 -servername localhost </dev/null 2>/dev/null | openssl x509 -noout -issuer
   ```

   The issuer should be `Caddy Local Authority`.

3. **Add it to the browser's own list.** Some browsers ignore the system store:
   - **Chrome or Edge:** open `chrome://certificate-manager` (or `edge://certificate-manager`), then go to **Local certificates** → **Installed by you** → **Trusted Certificates** → **Import**, and pick `caddy-root.crt`. Older versions: Settings → Privacy and security → Security → Manage certificates → **Authorities** → Import, and tick "Trust this certificate for identifying websites".
   - **Chrome on Linux, from a terminal:** it reads `~/.pki/nssdb`. Get `certutil` from `nss-tools` (Fedora) or `libnss3-tools` (Debian/Ubuntu), then run:

     ```sh
     certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "Caddy Local Authority" -i caddy-root.crt
     ```

   - **Firefox:** Settings → Privacy & Security → Certificates → View Certificates → **Authorities** → Import, and tick "Trust this CA to identify websites". On Windows and macOS you can instead set `security.enterprise_roots.enabled` to `true` in `about:config` so it reads the system store.
   - **Flatpak or Snap browsers** run in a sandbox that cannot see the system store, so use the browser's own import above.

4. **Start over with a new authority.** Use this if the files got mixed up. It keeps the database:

   ```sh
   docker compose rm -sf web
   docker volume rm diamomd_caddy_data
   docker compose up -d web
   ```

   Then remove the old certificate from your system and browser, and trust the new one from the top of this section. On Fedora, for example:

   ```sh
   sudo rm /etc/pki/ca-trust/source/anchors/caddy-root.crt
   sudo update-ca-trust
   ```

5. **Skip it for now.** On the warning page, click **Advanced** → **Proceed to localhost**. The app works, including sync, but the warning comes back in each new browser session.

### Share it through ngrok

For the team and QA, expose the same stack through [ngrok](https://ngrok.com). The free plan includes one dev domain that stays the same across restarts (shown in the ngrok dashboard).

ngrok handles HTTPS itself, so Caddy only needs plain HTTP for that domain. In `.env`:

```sh
SITE_ADDRESS=http://your-name.ngrok-free.app
BETTER_AUTH_URL=https://your-name.ngrok-free.app
TRUST_PROXY=2
```

(`TRUST_PROXY=2` trusts the two hops in front of the API — Caddy and ngrok — so rate limiting sees each visitor's real IP without trusting client-spoofed `X-Forwarded-For` headers. Use `1` behind Caddy alone, or `false` when hitting the API directly.)

Then:

```sh
docker compose up -d --build
ngrok http 80 --url=https://your-name.ngrok-free.app
```

Open the ngrok address. Things to know about the free plan:

- The first visit shows an ngrok warning page. Click "Visit Site" once: it sets a cookie for 7 days, and the app's own requests then pass.
- Limits: 1 GB of data out and 20,000 HTTP requests per month, and 100 new connections per minute.
- Anyone with the link can create notes. Share it only with the team.

To go back to local HTTPS, set both values back to `localhost` / `https://localhost` and run `docker compose up -d`.

## Install (for development)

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

- `apps/api/.env` is what the API reads when you run it with `pnpm dev`.
- `.env` at the repo root is read by Docker Compose: the database settings, and everything the containers need when you [run the whole app](#run-the-whole-app).
- Every variable is explained in the example files. Both default passwords and the auth secret are **public**: use new ones anywhere that is not your own machine.

## Start the database

```sh
docker compose up -d postgres
```

This starts Postgres 18 only (a plain `docker compose up` would start the whole app). Optionally add pgAdmin, a web UI for the database:

```sh
docker compose --profile tools up -d pgadmin
```

Both listen on your machine only (`127.0.0.1`).

| Service  | Address                 | Notes                                                                     |
| -------- | ----------------------- | ------------------------------------------------------------------------- |
| Postgres | `localhost:5432`        | `DATABASE_URL` in `apps/api/.env.example` already points here             |
| pgAdmin  | <http://localhost:5050> | No login. The database is listed; it asks for the Postgres password once. |

`docker compose ps` should show Postgres as `healthy`. Stop with `docker compose --profile tools down`. Add `-v` to also delete the data.

## Run migrations

```sh
pnpm --filter @diamomd/api db:migrate
```

## Start the backend and the frontend

```sh
pnpm dev
```

This starts both in watch mode. The API listens on <http://localhost:3333>, with every route under `/api` (its reference docs are at <http://localhost:3333/api/docs>), and the frontend on <http://localhost:5173>, which forwards `/api` to the API.

## Everyday commands

| Command                                  | What it does                                                   |
| ---------------------------------------- | -------------------------------------------------------------- |
| `pnpm lint`                              | ESLint in every package                                        |
| `pnpm typecheck`                         | TypeScript in every package, tests included                    |
| `pnpm test`                              | Tests in every package (needs `docker compose up -d postgres`) |
| `pnpm format` / `pnpm format:check`      | Fix / check formatting with Prettier                           |
| `pnpm --filter @diamomd/api db:generate` | Create a migration after changing the schema                   |

A pre-commit hook checks staged files, and the same checks run in CI on every pull request. If the hook is missing after you pulled changes, run `pnpm exec husky` once.

## Branches

- `develop` is staging: feature branches open pull requests against it.
- `main` is production: it only receives merges from `develop`.

## Troubleshooting

- **Port already in use:** change `POSTGRES_PORT` or `PGADMIN_PORT` in the root `.env`, and `DATABASE_URL` in `apps/api/.env` if you changed the Postgres one.
- **Changed `POSTGRES_USER`, `POSTGRES_PASSWORD` or `POSTGRES_DB` and nothing happens:** they only apply to a new volume. Run `docker compose down -v` and start again (this deletes the data).
- **Type errors about `@diamomd/shared`:** run `pnpm --filter @diamomd/shared build`.
- **Ports 80 or 443 already in use** (whole app): stop whatever uses them (another web server, another Caddy). The app has to be on 443 so that `https://localhost` works without a port.
- **Browser says the certificate is not trusted:** [trust the local certificate](#trust-the-local-certificate-once), then go through [If the browser still warns](#if-the-browser-still-warns).
- **Login does nothing or the session is lost** (whole app): `BETTER_AUTH_URL` must be exactly the address in the browser bar, with `https://`. Run `docker compose up -d` after changing `.env`.
