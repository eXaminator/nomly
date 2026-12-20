<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Local dev server & databases

The dev server reads `DATABASE_URL` from `.env.local` (defaults to `./data/nomly.db`). It does **not** auto-run migrations — only the Docker entrypoint does. So always migrate a fresh DB before serving it.

**Databases under `data/`:**
- `data/nomly.db` — the normal local dev DB (`.env.local` default).
- `data/prod/nomly.db` — **most recent prod copy.** Pulled manually with `scp 'docker-1:/DATA/AppData/nomly/data/nomly.db*' ./data/prod/` — the glob matters: prod runs in WAL mode, and recent changes can still sit in `nomly.db-wal`; copying only `nomly.db` silently drops them. Treat as pristine; never point the server at it directly (it would mutate the dump).
- `data/dev-seed/nomly-dev.{db,json}` — **dev seed:** a sanitized prod snapshot (no API tokens, sessions, login or OAuth tokens, MCP signing keys or app grants, no iCal feeds, no photo paths) built by `npm run seed:dev:create` from `data/prod/`. It is prod data, so it stays in the gitignored `data/` of the main checkout; worktrees find it there (a `data/dev-seed` inside a worktree would win — `--out <dir>` writes one elsewhere to try the pipeline).
- `data/nomly-prodtest.db` — disposable working copy of prod used to run dev against real data.

**Kill the dev server (port 3000):**
```bash
lsof -ti tcp:3000 | xargs kill
```

**Start dev normally (local dev DB):**
```bash
npm run dev
```

**Load the dev seed** into the local dev DB (migrates it too; dates move forward in whole weeks so the plan and purchase cadence line up with today). Only fills a missing/empty DB unless forced — stop the dev server before forcing:
```bash
npm run seed:dev:load            # empty DB only
npm run seed:dev:load -- --force # reset to the seed
```

**Start dev against the latest prod data:** refresh the working copy from the prod dump, migrate it to the current head, then serve it:
```bash
rm -f data/nomly-prodtest.db data/nomly-prodtest.db-shm data/nomly-prodtest.db-wal
cp data/prod/nomly.db data/nomly-prodtest.db
[ -f data/prod/nomly.db-wal ] && cp data/prod/nomly.db-wal data/nomly-prodtest.db-wal
node scripts/dev-db-prepare.mts data/nomly-prodtest.db   # only does something for a dump from before better-auth
DATABASE_URL=./data/nomly-prodtest.db npm run migrate
DATABASE_URL=./data/nomly-prodtest.db npm run dev
```
Note: only the DB is copied — prod photos and the live OIDC issuer (`.env.local`) are unchanged, so referenced images may be missing and login still hits the real IdP.

**Under Paseo** (`paseo.json`): the `dev` service runs `scripts/paseo-dev.sh local` (migrates; an empty DB gets the dev seed, else the base seed), `dev-prod` does the prod-copy dance above, `db-reset` force-loads the dev seed. The script binds Paseo's port/host and sets `BASE_URL` to the service's proxy URL. Worktrees link `.env.local` to the main checkout's.

**Databases from before better-auth** (a worktree's old dev DB, an old seed or prod dump): migration 0058 needs an email per user. `scripts/dev-db-prepare.mts` — run by `paseo-dev.sh` and `seed:dev:load` before migrating, never in Docker — migrates such a DB to 0057 and gives users without an email `dev-user-<id>@nomly.invalid`. The next Authentik login finds the user by its Authentik account and replaces the placeholder with the real address.

**Dev login:** the Authentik redirect URI is `<BASE_URL>/api/auth/callback/authentik` (better-auth). Every dev URL you log in through — `http://localhost:3000`, the Paseo proxy URLs — needs that path registered in the Authentik provider; the old `/api/auth/callback` entries no longer apply.

# Tests

`npm test` runs the unit suite (vitest) — fast, no browser, no server.

`npm run test:e2e` builds and runs the Playwright suite. It boots the app itself
against a disposable `data/e2e.db` (rebuilt and reseeded on every run) and puts a
**fault-injecting proxy** in front of it on port 3100, which the browser talks to:

```bash
npm run test:e2e                       # everything
npx playwright test --grep 503         # one scenario, against an existing build
```

Two details worth knowing before touching it:

- **Auth is bypassed without a test-only code path.** `tests/e2e/support/global-setup.ts`
  inserts a real better-auth user + session into the e2e DB and signs the
  session cookie with the same secret the app boots with, so no IdP is contacted
  and the app carries no test hooks. The user has no Authentik tokens on purpose.
- **The proxy is how "the server goes down" is simulated** (`GET /__mode/fail` →
  everything answers 503 text/html, `/__mode/pass` → back to normal). It has to
  be a real proxy rather than Playwright request interception, because the
  service worker must see the same responses the browser does — the reload loop
  those specs guard against is an interaction between the router, the service
  worker and the network.

Set `E2E_CHROMIUM_PATH` to use a Chromium already on the machine instead of the
build Playwright wants to download.

# MCP server

`/api/mcp` offers every `/api/v1` endpoint as MCP tools; better-auth is the OAuth server for it (Authentik stays the login). Details, client setup and logs: `docs/mcp.md`.

**Adding or changing an API route?** `tests/mcp-coverage.test.ts` fails until the endpoint is in some tool's `covers` (`src/lib/mcp/tools/*`) or in `NOT_OVER_MCP` with a reason. Tools call the route handler in-process via `callRoute` — keep behavior in the route, not in the tool. Test tools with `callTool` from `tests/_helpers/mcp.ts`.
