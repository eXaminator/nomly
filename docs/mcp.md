# MCP server

nomly offers its whole API to AI assistants over the Model Context Protocol
at **`<BASE_URL>/api/mcp`**, e.g. `https://nomly.weingaertner.pro/api/mcp`.
An assistant connected there can search recipes, plan the week, keep the
shopping list and maintain the master data. It acts as the user who connected
it, and only with the access that user allowed.

## Connecting a client

Nothing has to be registered in nomly beforehand. Clients identify themselves
with a Client ID Metadata Document (CIMD), so there is no dynamic client
registration and no client secret.

- **Claude (web, desktop, mobile):** Settings → Connectors → *Add custom
  connector*, URL `https://nomly.weingaertner.pro/api/mcp`.
- **Claude Code:**
  ```bash
  claude mcp add --transport http nomly https://nomly.weingaertner.pro/api/mcp
  ```
  then run `/mcp` in a session to sign in.

Connecting starts this flow:

1. Login through Authentik, unless you already have a nomly session.
2. The consent page `/consent` shows which app asks, as whom, and for which
   access.
3. After you click *Erlauben*, the app gets tokens and is listed under
   **Einstellungen → Verbundene Apps**.

## Access (scopes)

| Scope | Allows | Tools |
|---|---|---|
| `nomly:read` | Read recipes, plan, shopping list, settings; previews and parsers that change nothing | all read tools |
| `nomly:write` | Change recipes, plan, shopping list, staples, master data | all write tools |
| `nomly:admin` | Manage users and API tokens | `admin_*` |

A client only sees the tools its token allows. Without `nomly:write`, the write
tools are not listed at all. The OIDC scopes `openid profile email
offline_access` cover the login and the refresh token.

## Tokens and revocation

- **Access token:** a JWT for `<BASE_URL>/api/mcp`, valid for 1 hour.
- **Refresh token:** valid for 30 days and rotated on every use.
- **Revoking access:**
  - **Disconnecting an app** under *Verbundene Apps* deletes its grant and
    every token it holds. `/api/mcp` checks the grant on every request, so a
    disconnected app is refused at once, even with an access token that has
    not expired yet.
  - **Removing a user** under *Benutzer* revokes all of that user's apps.

## Tools

69 tools cover all `/api/v1` endpoints. Related operations are grouped behind
an `action`, `kind` or `source` field, which keeps the list short enough for a
model to choose well.

| Module (`src/lib/mcp/tools/`) | Area |
|---|---|
| `recipes`, `photos` | search, read, create/update/delete, flags, URL import, import failures, bulk reparse, photos (returned as images) |
| `plan`, `ical` | meal plan, planner settings, reminders, calendar events, iCal feeds |
| `shopping`, `staples` | shopping list, amounts and sources, stock, skip/unavailable, adding from meals/staples/due-soon, staple groups |
| `masterdata` | articles, categories, units, tags, supermarkets, quantifiers (`kind`), with impact, merge, bulk |
| `ingredients` | parse, match, check, similar, usage, alias collisions, merge proposals, unit conversions |
| `admin` | users, API tokens |

The prompt **`nomly_guide`** explains the domain and the usual workflows to the
model. The server's `instructions` give a short version of it.

How a tool works: each tool is a thin adapter that calls the existing route
handler in-process (`callRoute`), as the user the token belongs to
(`runAsPrincipal`). Validation, realtime updates and error codes are therefore
the same as in the app. A route error comes back as a tool error that starts
with the HTTP status.

### Adding an API route

`tests/mcp-coverage.test.ts` fails for any `/api/v1` endpoint that no tool
lists in its `covers`. Either extend a tool or add one, or list the endpoint
in `NOT_OVER_MCP` with a reason. Today that list only holds
`/connected-apps`: an app must not manage the grants themselves. Tool tests
use `tests/_helpers/mcp.ts` (`callTool`).

## Logs

Every tool call writes one JSON line to stdout:

```json
{"mcp":"tool","tool":"shopping_item_add","userId":"1","clientId":"https://claude.ai/…","ms":12,"outcome":"ok","status":201}
```

`outcome` is `ok`, `error` (the route answered 4xx/5xx, with its `status`) or
`exception`. A request refused because its grant is gone logs
`{"mcp":"rejected",…}`. Arguments and results are never logged.

```bash
docker logs nomly 2>&1 | grep '"mcp"'
```

## Authentik

Nothing extra to configure: nomly is the OAuth server for MCP clients, and
Authentik stays the login behind it. The only redirect URI Authentik needs is
the one for the nomly login, `<BASE_URL>/api/auth/callback/authentik`.

## Discovery (for debugging)

- `<BASE_URL>/.well-known/oauth-protected-resource/api/mcp` is the resource
  metadata. An unauthenticated `POST /api/mcp` answers 401 with a pointer to
  it.
- `<BASE_URL>/.well-known/oauth-authorization-server/api/auth` is the
  authorization server metadata, including
  `client_id_metadata_document_supported: true`.
