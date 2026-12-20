# Plan: better-auth-Migration + MCP-Server

Stand: 2026-12-19 · better-auth 1.7.31, `@better-auth/mcp` 1.7.31, `@modelcontextprotocol/server` 2.6.0 (MCP-Spec 2026-07-28)

## Ziel

1. Die Authentifizierung läuft über **better-auth**. Login-Quelle bleibt **Authentik** (OIDC, über das `genericOAuth`-Plugin).
2. Nomly bekommt einen **MCP-Server** unter `/api/mcp`. better-auth ist dafür der OAuth-2.1-Authorization-Server (`@better-auth/mcp`, das auf `@better-auth/oauth-provider` aufbaut, plus `jwt()` und `cimd()`).
3. Der MCP-Server kann **alles, was API und UI können**. Ein Test stellt sicher, dass das so bleibt.

## Ist-Zustand (better-auth ist noch nicht eingeführt)

| Baustein | Heute |
|---|---|
| Login | eigene Routen `api/auth/{login,callback,logout}` mit `openid-client` gegen Authentik (PKCE, `offline_access`) |
| Session | `iron-session`-Cookie `__nomly_session` (versiegelt, ohne DB-Eintrag). Läuft nach 30 Tagen Inaktivität ab. Erneuerung über den Refresh-Token in `session-renewal.ts` |
| Auth-Prüfung | ausschließlich `src/proxy.ts`. Er prüft der Reihe nach (1) Session-Cookie, (2) Bearer-`api_token` (`full`/`embed`), (3) Embed-Token-Tausch `?k=`, (4) Embed-Cookie. Die Routen selbst prüfen nicht |
| WebSocket | `server.mts` prüft beim Upgrade Bearer oder iron-session |
| Benutzer | Tabelle `user` (Integer-ID, `sub`, `name`), angelegt über `upsertUserFromSession` / `getCurrentUser()` (liest `cookies()`) |
| E2E | `global-setup.ts` erzeugt ein iron-session-Cookie selbst |
| API | 99 `route.ts` unter `api/v1` mit etwa 185 Kombinationen aus Methode und Pfad. Die Routen sind dünn, die Logik steckt in `src/lib/**`. Viele mutierende Routen rufen `publishShoppingChanged()` und die Offline-Mutations-Deduplizierung auf |

Es gibt Lücken zwischen UI und API: Einige Daten liest das UI nur per RSC direkt aus `src/lib`. Bekannt ist bisher:
**iCal-Termine im Planer** (`lib/ical/events`, `plan/page.tsx`). Dafür gibt es keinen API-Endpunkt. Phase 2 sucht die restlichen Lücken systematisch.

## Architekturentscheidungen

### A1 — Eine einzige `user`-Tabelle, die better-auth gehört
Die bisherige Tabelle `user` (`id`, `sub`, `name`, `lastLoginAt`, `favoritesSeededAt`) würde neben better-auth fast nur Duplikate enthalten: `sub` steckt in `account.accountId`, `name` im better-auth-User. Auf sie verweisen nur zwei Fremdschlüssel (`recipe_favorite.user_id` mit cascade, `ingredient_purchase.user_id` mit set null). Deshalb übernimmt better-auth die Tabelle selbst, statt eine zweite daneben zu stellen.

Ziel ist das Standard-Schema von better-auth, ohne Sonderfelder, Platzhalter oder Hooks, die Altlasten ausgleichen. Die Migration bringt die Bestandsdaten in genau dieses Schema.

- better-auth arbeitet auf `user` und legt `session`, `account` und `verification` an, dazu `jwks` und die OAuth-Provider-Tabellen (`oauth_client`, `oauth_access_token`, `oauth_refresh_token`, `oauth_consent`, …).
- `user` hat danach genau die Standardfelder: `id` (Text), `name`, `email` (unique, not null), `emailVerified`, `image`, `createdAt`, `updatedAt`. Es gibt keine `additionalFields`.
- **Entfällt ersatzlos:**
  - `sub`: Der Wert steht künftig in `account.accountId`.
  - `lastLoginAt`: Die Anzeige „Zuletzt angemeldet“ in den Einstellungen entfällt.
  - `favoritesSeededAt` samt `favorite-seed.ts` und `seedFavoritesFromTags`: Das war eine einmalige Übernahme der Familywall-Favoriten. Sie hing fest an den Namen „Steven“ und „Janine“, und beide sind längst übernommen.
  - `upsertUserFromSession` und `ensureUserFromSession`.
- **IDs:** Die Spalte `id` wird zu Text, wie es better-auth erwartet. Kein `generateId: "serial"`, kein Integer-Sonderweg. Bestehende Werte werden als Text übernommen, neue Nutzer bekommen IDs von better-auth. `recipe_favorite.user_id` und `ingredient_purchase.user_id` werden ebenfalls Text. In SQLite heißt das: die drei Tabellen neu aufbauen und die Daten kopieren.
- **Bestehende Nutzer werden vollständig überführt:** Die Migration legt pro Nutzer die `account`-Zeile an (`providerId = "authentik"`, `accountId = sub`, `userId = id`). Das ist genau der Datensatz, den better-auth selbst angelegt hätte, und der erste Login findet so den bestehenden Nutzer. Die dafür nötige echte E-Mail-Adresse kommt aus Vorstufe 1a (siehe Phase 1). Die Migration bricht mit einer klaren Meldung ab, wenn einem Nutzer die E-Mail fehlt. Sie rät nichts und erzeugt keine Platzhalter.
- Im MCP-Token ist `sub` direkt die User-ID, es gibt keine Zuordnungsschicht. `getCurrentUser()` liefert den better-auth-User bzw. den MCP-Principal.

### A2 — Authentik über `genericOAuth`, keine lokalen Passwörter
- Konfiguration: `genericOAuth({ config: [{ providerId: "authentik", discoveryUrl: OIDC_ISSUER + "/.well-known/openid-configuration", clientId, clientSecret, scopes: ["openid","profile","email","offline_access"], overrideUserInfo: true }] })`. `emailAndPassword` bleibt aus.
- `/login` ist eine kleine Seite, die sofort `signIn` mit Authentik auslöst. Sie leitet weiter zu `next` oder zum laufenden OAuth-Authorize-Request des MCP-Flows.
- In Authentik muss eine **neue Redirect-URI** eingetragen werden: `${BASE_URL}/api/auth/callback/authentik` (in Phase 0 bestätigt).
- Logout: better-auth `signOut`, danach wie bisher zu `OIDC_END_SESSION_URL`.

### A3 — Session-Lebensdauer wie bisher
- `session.expiresIn = 30 Tage`, `updateAge = 1 Tag`. Das ergibt ein gleitendes 30-Tage-Fenster, also dieselbe Inaktivitäts-Semantik wie heute. Kein `cookieCache`: Die Session-Abfrage ist ein Index-Lookup in der lokalen SQLite, und ohne Cache wirkt ein Widerruf (Logout, Nutzer löschen) sofort.
- `session-renewal.ts` mit In-Flight-Map und Retry-Sperre entfällt.
- **Offen, in Phase 1 nicht umgesetzt:** Heute prüft jede Erneuerung bei Authentik, ob der Nutzer noch gültig ist. Ein dort deaktivierter Account verliert so den Zugang. better-auth macht das nicht von selbst. Option: Bei jeder `updateAge`-Verlängerung wird der Authentik-Refresh-Token einmal eingelöst. Antwortet Authentik mit `invalid_grant`, wird die Session widerrufen.

### A4 — Bestehende API-Tokens bleiben
Die Tabelle `api_token` (Home Assistant, Import-CLI, Embed-Iframe mit `?k=`) bleibt unverändert. Eine Umstellung auf das `apiKey`-Plugin von better-auth wäre ein eigener, späterer Schritt, weil das Embed-Verhalten daran hängt. Der Proxy prüft künftig in dieser Reihenfolge:
1. better-auth-Session (`auth.api.getSession({ headers })`, der Proxy läuft in Next 16 auf Node)
2. Bearer `api_token`
3. Embed-Tausch
4. Embed-Cookie
5. 401 oder Redirect auf `/login?next=…`

Neu ohne Auth-Gate im Proxy: `/api/auth/*` (better-auth-Handler), `/api/mcp` (schützt sich selbst mit `requireMcpAuth`), `/.well-known/oauth-*` und `/login`. Der Service Worker cacht keinen dieser Pfade.

### A5 — MCP-Endpunkt
- `src/app/api/mcp/route.ts`: `createMcpHandler(() => buildNomlyMcpServer(), { legacy: "reject" })`, eingehängt hinter `requireMcpAuth(auth, …, { resource: BASE_URL + "/api/mcp" })`. Exportiert wird nur `POST`. Der Server ist zustandslos und braucht keinen Session-Store.
- Plugins: `jwt({ disableSettingJwtHeader: true })`, `mcp({ loginPage: "/login", consentPage: "/consent", resource, scopes })`, `cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" })` und zuletzt `nextCookies()`. `disabledPaths: ["/token"]` wie in der Doku.
- Well-known: eine Catch-all-Route `app/.well-known/[...path]/route.ts`, die an `auth.handler` weiterreicht (better-auth liefert beide Dokumente selbst).
- `/consent`: zeigt den Client-Namen und die angefragten Scopes und bietet „Erlauben“ und „Ablehnen“ an (`authClient.oauth2.consent`).
- Clients: nur CIMD, DCR bleibt aus. Claude.ai und Claude Code nutzen CIMD (in Phase 0 geprüft).

### A6 — Scopes
| Scope | Erlaubt |
|---|---|
| `nomly:read` | alle lesenden Tools |
| `nomly:write` | Anlegen und Ändern von Rezepten, Plan, Einkauf, Standards, Stammdaten, Kalender-Feeds |
| `nomly:admin` | Benutzer löschen, API-Tokens anlegen und widerrufen, Bulk-, Merge- und Reparse-Operationen auf Stammdaten |

Jedes Tool deklariert seinen Scope. Fehlt der Scope, antwortet der Server mit `createInsufficientScopeError` (Step-up). Dazu kommen die MCP-Tool-Annotations `readOnlyHint`, `destructiveHint` und `idempotentHint`.

### A7 — Ein Pfad zur Fachlogik: Tools rufen die Route-Handler im selben Prozess auf
Ein MCP-Tool ist ein dünner Adapter: `callRoute(GET|POST…, { params, query, body })`. Der Helper baut ein `Request`, ruft die exportierte Handler-Funktion der bestehenden `route.ts` direkt auf und übersetzt die Antwort (JSON, Status, Fehlertext) in ein MCP-Tool-Ergebnis (`structuredContent` bzw. `isError`).

- **Warum nicht direkt die Services aufrufen?** Validierung, `publishShoppingChanged()` (Echtzeit-Updates anderer Geräte), Mutations-Deduplizierung und Fehlercodes liegen heute in den Routen. Jede Duplizierung würde mit der Zeit auseinanderlaufen. Ein In-Process-Aufruf garantiert dasselbe Verhalten wie im UI, ohne HTTP-Umweg und ohne zweiten Auth-Durchlauf.
- **Eingabeschemas:** Die zod-Schemas, die heute inline in den Routen stehen, werden exportiert und im Tool wiederverwendet (SDK v2 nimmt zod bzw. Standard Schema). Routen ohne Schema bekommen eines. So sind Tool-Schema und Validierung identisch.
- **Wer handelt:** `getCurrentUser()` liest heute `cookies()`. Neu ist `src/lib/auth/principal.ts` mit einem `AsyncLocalStorage<Principal>`. Der MCP-Handler setzt `{ kind: "user", userId: claims.sub, scopes, via: "mcp" }` aus den Token-Claims. `getCurrentUser()` liest zuerst den ALS-Principal und fällt sonst auf `auth.api.getSession({ headers: await headers() })` zurück. Dadurch funktionieren Favoriten, Einkaufsreihenfolge usw. per MCP pro Person.

### A8 — Tool-Zuschnitt: nach Fachbereich gruppiert, keine 1:1-Abbildung der Endpunkte
185 Einzel-Tools würden die Tool-Auswahl eines Modells deutlich verschlechtern. Deshalb gibt es etwa 50 Tools. Gleichartige Operationen werden über ein diskriminiertes `action`- bzw. `kind`-Feld zusammengefasst. Sprechende Beschreibungen erklären die Fachbegriffe (Standards, Mengenwörter, Due-Soon, Lagerbestand).

| Bereich | Tools (Entwurf) | Endpunkte |
|---|---|---|
| Rezepte | `recipes_search`, `recipe_get`, `recipe_create`, `recipe_update`, `recipe_delete`, `recipe_flags` (favorite / needs-update), `recipe_import_url`, `recipe_import_failures` (list/get/delete/clear), `recipe_reparse` (scan/apply/mutes) | `recipes/**` |
| Fotos | `photo_upload` (aus URL oder base64), `photo_get` (liefert MCP-Image-Content) | `photos/**` |
| Plan | `meal_plan_list`, `meal_plan_add`, `meal_plan_update`, `meal_plan_delete` (optional mit Einkauf), `meal_plan_arrange` (move/reorder/reorder-day/duplicate-next), `meal_plan_insights` (shopping-impact, upcoming-ingredient-uses), `calendar_events` (neu, Lücke), `planner_settings` (get/update) | `meal-plans/**`, `settings/planner` |
| Einkauf | `shopping_list_get`, `shopping_summary`, `shopping_autocomplete`, `shopping_item_add`, `shopping_item_update` (check/note/delete/replace), `shopping_item_amounts` (amount/manual/source/staple-source), `shopping_item_skip`, `shopping_item_stock`, `shopping_unavailable`, `shopping_store_availability`, `shopping_add_from` (meals/staples/due-soon, jeweils mit `preview: true`), `shopping_stock_check` (preview/apply), `shopping_today_meal_status`, `shopping_clear` | `shopping/**` |
| Standards | `staple_groups` (list/get/create/update/delete), `staple_group_items` (add/update/remove) | `staple-groups/**` |
| Stammdaten | `masterdata_list`, `masterdata_get`, `masterdata_create`, `masterdata_update`, `masterdata_delete`, `masterdata_impact`, `masterdata_merge`, `masterdata_bulk`, jeweils mit `kind ∈ {ingredient, category, unit, tag, supermarket, quantifier}` | `{ingredients,categories,units,tags,supermarkets,quantifiers}/{manage,impact,merge,bulk}` |
| Zutaten-Werkzeuge | `ingredient_parse`, `ingredient_match`, `ingredient_check`, `ingredient_similar`, `ingredient_usage`, `ingredient_reparse`, `ingredient_alias_collisions`, `ingredient_merge_proposals`, `ingredient_conversions` (bulk set/delete) | `ingredients/*` |
| Erinnerungen | `reminders_list` | `reminders` |
| Kalender-Feeds | `ical_feeds` (list/get/create/update/delete/refresh) | `ical-feeds/**` |
| Admin | `users` (list/delete), `api_tokens` (list/create/revoke) | `users/**`, `api-tokens/**` |

Zusätzlich gibt es Resources für den Lesezugriff ohne Tool-Aufruf: `nomly://shopping-list`, `nomly://plan/{week}`, `nomly://recipe/{id}`. Bewusst nicht über MCP abgebildet sind `api/auth/*` und `api/health`.

### A9 — Paritätstest
Ein vitest-Test, `tests/mcp-coverage.test.ts`, durchsucht `src/app/api/v1/**/route.ts` nach exportierten Methoden. Jedes Paar aus Pfad und Methode muss entweder in der Tool-Registry vorkommen (jedes Tool deklariert `covers: ["POST /shopping/items", …]`) oder mit Begründung auf einer expliziten Ausnahmeliste stehen. Eine neue Route ohne Tool lässt den Test scheitern. So bleibt „der MCP kann alles“ dauerhaft wahr.

## Phasen

### Phase 0 — Spike (erledigt 2026-12-20, Branch `spike-better-auth-mcp`, nicht zum Mergen)
Lokal mit better-auth 1.7.31, `@better-auth/mcp`/`cimd` 1.7.31, `@modelcontextprotocol/server` 2.6.0 gegen den Dev-Server mit Dev-Seed. Ergebnisse:

- **Zuordnung beim Login, bestätigt im Quellcode** (`handleOAuthUserInfo`): better-auth sucht zuerst über `(providerId, accountId)` und erst danach über die E-Mail. `genericOAuth` setzt `accountId` auf den `sub` aus dem ID-Token von Authentik, also genau den heute in `user.sub` gespeicherten Wert. Die vorab angelegten `account`-Zeilen greifen damit.
- **Authentik:** Discovery gegen `auth.weingaertner.pro` funktioniert. Der Login startet mit `POST {basePath}/sign-in/social` `{ provider: "authentik" }`. Callback ist `{basePath}/callback/authentik`, in Prod also **`https://<host>/api/auth/callback/authentik`**. Diese URI muss in Authentik eingetragen werden. Die Scopes enthalten `offline_access`, Authentik liefert also einen Refresh-Token (wie heute). Den echten Login konnte ich ohne eingetragene localhost-Redirect-URI nicht durchspielen.
- **OAuth-Ablauf für MCP, Ende-zu-Ende getestet:** authorize → `/consent` → `POST /oauth2/consent { accept, oauth_query }` → Code → Token mit PKCE und `resource`. Ergebnis: JWT-Access-Token mit `aud = …/api/mcp`, Refresh-Token und `sub` gleich der better-auth-User-ID. Ohne Token antwortet `/api/mcp` mit 401 und `WWW-Authenticate: Bearer resource_metadata=…`.
  - Native Clients mit Loopback-Redirect brauchen `application_type: "native"`.
  - Der Consent-POST verlangt einen `Origin`-Header, den der Browser ohnehin mitschickt.
- **Well-known:** Die beiden Metadaten-Dokumente (`/.well-known/oauth-protected-resource/api/mcp`, `/.well-known/oauth-authorization-server/api/auth`) liefert better-auth selbst über `onRequest`. Nötig ist nur eine Catch-all-Route `app/.well-known/[...path]/route.ts`, die an `auth.handler` weiterreicht. Die Auth-Server-Metadaten enthalten `client_id_metadata_document_supported: true`.
- **MCP-SDK v2:** `createMcpHandler(factory, { legacy: "reject" })`. `requireMcpAuth` liefert die Token-Claims, daraus wird `authInfo` (`scopes`, `clientId`, `extra.sub`) gebaut. `authInfo` kommt sowohl in der Factory als auch im Tool an (`ctx.http.authInfo`). Clients müssen die Header `Mcp-Method`/`Mcp-Name` mitschicken, das erledigen die offiziellen Clients.
- **Direkter Aufruf der Routen (A7), funktioniert:** `GET /api/v1/recipes` aus einem Tool liefert 200 mit 513 Rezepten. `PATCH /recipes/:id/favorite` setzt mit einem `AsyncLocalStorage`-Principal, den `getCurrentUser()` liest, den Favoriten für den richtigen Nutzer. `cookies()` innerhalb des MCP-Requests wirft keinen Fehler.
- **Clients:** Laut den Connector-Docs von Claude nutzen Claude.ai (Web, Desktop, Mobile) und Claude Code **CIMD**, sobald der Server `client_id_metadata_document_supported: true` und `"none"` als Token-Auth-Methode anbietet. Beides ist der Fall. **DCR bleibt aus.** Claude.ai nutzt die Redirect-URI `https://claude.ai/api/mcp/auth_callback`, Claude Code einen Loopback-Redirect. Bekanntes Risiko: Ein Bug in Claude Code ab 2.1.80 betraf CIMD mit lokalem Callback-Port (Issue #37747), das beim ersten echten Test prüfen.
- **Schema:** `npx auth@1.7.31 generate` erzeugt mit dem Drizzle-Adapter ein Drizzle-Schema mit snake_case-Spalten (`email_verified`, `created_at` als `timestamp_ms`, Text-IDs). Daraus werden die Tabellen in `schema.ts` übernommen, die Migration erzeugt wie gewohnt `drizzle-kit generate`. Den Umbau der Bestandsdaten (`user`, FKs, `account`-Zeilen) schreibe ich von Hand dazu.

### Phase 1a — Vorstufe: E-Mail-Adressen erfassen (eigener kleiner Deploy)
Die E-Mail-Adresse steht heute nur in Authentik und im Session-Cookie, nicht in der DB. Damit die Umstellung sie sauber übernehmen kann, wird sie vorher erfasst:
- Spalte `user.email` anlegen (Migration `0057_user_email`). Der Login-Callback schreibt `email` aus den Authentik-Claims. `ensureUserFromSession`, das bei jedem Seitenaufruf über die `AppShell` läuft, ergänzt eine fehlende oder veraltete Adresse aus dem Session-Cookie. Das Cookie enthält die E-Mail seit dem Login (Scope `email`), es ist also kein Neu-Login nötig.
- Nach dem Deploy reicht es, wenn jeder Nutzer die App einmal benutzt. Danach mit einer Abfrage auf der Prod-DB prüfen, dass alle Nutzer eine E-Mail haben. Nutzer ohne E-Mail, also längst inaktive, vor Phase 1 bewusst löschen.

### Phase 1 — Auth auf better-auth umstellen (ohne MCP) — umgesetzt 2026-12-20
1. Abhängigkeiten: `better-auth` und `@better-auth/drizzle-adapter` 1.7.31, exakt gepinnt. `openid-client` entfällt. `iron-session` bleibt nur für den Embed-Cookie.
2. `src/lib/auth/server.ts`: `getAuth()` baut die better-auth-Instanz beim ersten Aufruf, nicht beim Import, weil `next build` und Tests keine Env haben. Secret ist `SESSION_SECRET`, Base-URL `BASE_URL`. Es gibt keine neuen Env-Variablen.
3. Schema und Migration `0058_better_auth` (A1): `user` im Standard-Schema von better-auth, `session`/`account`/`verification`, Unique-Index auf `account(provider_id, account_id)`. Bestehende Nutzer werden mit Text-ID, kleingeschriebener E-Mail und `account`-Zeile aus `sub` übernommen. Fehlt eine E-Mail, bricht die Migration ab und rollt zurück. Abgedeckt durch `tests/better-auth-migration.test.ts`.
4. Routen:
   - `app/api/auth/[...all]` ist der better-auth-Handler mit dem Callback `/api/auth/callback/authentik`.
   - `app/login` (GET, `?next=`) startet `signInSocial` und leitet zu Authentik weiter.
   - `app/logout` beendet die Session und leitet zu `OIDC_END_SESSION_URL` weiter.
   - Die alten Routen `api/auth/{login,callback,logout}`, `oidc.ts`, `session.ts`, `server-session.ts` und `session-renewal.ts` entfallen.
5. `proxy.ts`: Pfad 1 nutzt `getAuth().api.getSession` und reicht ein bei der Verlängerung neu gesetztes Cookie durch. `/login` und `/logout` sind ohne Session erreichbar. Ohne Session leitet er zu `/login?next=…` weiter.
6. `server.mts`: Beim WebSocket-Upgrade prüft `getAuth().api.getSession({ headers: fromNodeHeaders(req.headers) })`.
7. `getCurrentUser()` liefert `{ id, name, email }` aus der Session. Die Nutzer-IDs sind überall Text: Favoriten, Rezeptliste mit `?fav=`, Einkaufs-Historie, Benutzerverwaltung. Entfallen sind „Zuletzt angemeldet“ und das Favoriten-Seeding.
8. E2E: `global-setup` legt einen echten User und eine Session in `data/e2e.db` an und signiert das Cookie mit `makeSignature`.
9. Dev-Seed: `seed:dev:create` entfernt `session` und `verification` sowie die Authentik-Tokens in `account`. **Der vorhandene Dev-Seed stammt von vor 0057, seine Nutzer haben keine E-Mail.** `seed:dev:load` scheitert deshalb an 0058, bis der Seed aus einem aktuellen Prod-Dump neu erstellt ist.
10. Nicht umgesetzt: Revalidierung gegen Authentik (A3).

**Rollout-Hinweis:** Alle bestehenden Sessions werden ungültig, jeder meldet sich einmal neu an. Vor dem Deploy die Authentik-Redirect-URI `<BASE_URL>/api/auth/callback/authentik` eintragen (erledigt).

### Phase 2 — Principal-Kontext und Lücken schließen — umgesetzt 2026-12-20
1. `src/lib/auth/principal.ts`: `runAsPrincipal({ userId, scopes, clientId }, fn)` auf Basis von `AsyncLocalStorage`. `getCurrentUser()` liest zuerst den Principal und erst danach die Session. Getestet wird auch, dass ein Route-Handler (Favorit) im Principal-Kontext für den richtigen Nutzer schreibt.
2. Lückenanalyse: Alle `page.tsx` unter `(app)` und `embed` wurden gegen die API abgeglichen. Einzige echte Lücke waren die iCal-Termine im Planer. Neu ist `GET /api/v1/calendar-events?from&to`: Termine aller aktiven Feeds nach Datum, wie im Planer, und es stößt wie die Seite das Aktualisieren veralteter Feeds im Hintergrund an. Alles andere, was Seiten direkt aus `src/lib` lesen, gibt es auch über die API. `getMealDateForRecipe` (Rezeptseite mit `?meal=`) ergibt sich aus `GET /meal-plans`.
3. Das Exportieren der Inline-zod-Schemas aus den Routen geschieht in Phase 4 pro Tool, dort, wo das Schema gebraucht wird.

### Phase 3 — MCP-Grundgerüst — umgesetzt 2026-12-20
1. Abhängigkeiten: `@better-auth/mcp`, `@better-auth/cimd`, `@better-auth/oauth-provider` (1.7.31) und `@modelcontextprotocol/server` (2.6.0), exakt gepinnt.
2. Plugins in `getAuth()`: `jwt({ disableSettingJwtHeader: true })`, `mcp({ loginPage: "/login", consentPage: "/consent", resource: <BASE_URL>/api/mcp, scopes })` und `cimd({ metadataProfile: "mcp-2026-07-28" })`, dazu `disabledPaths: ["/token"]`. DCR bleibt aus. Migration `0061` (umnummeriert, weil main zwischenzeitlich `0059_supermarket_walk_correction` und `0060_walk_correction_moved` bekam) legt nur neue Tabellen an (`jwks`, `oauth_*`).
3. Seiten und Routen:
   - `/login` reicht die signierte Autorisierungsanfrage (`sig=…`) als `oauth_query` an den Authentik-Login weiter. Nach dem Callback setzt better-auth die Autorisierung fort.
   - `/consent` zeigt Client, Nutzer und Berechtigungen (deutsche Texte in `scope-labels.ts`) und sendet „Erlauben“ bzw. „Ablehnen“ an `/api/auth/oauth2/consent`.
   - `/.well-known/[...path]` reicht an `auth.handler` weiter.
   - Der Proxy lässt `/.well-known/` und `/api/mcp` ohne Session durch.
4. `src/lib/mcp/`:
   - `handler.ts`: `requireMcpAuth` → `runAsPrincipal` → `createMcpHandler({ legacy: "reject" })`
   - `server.ts`: Tool-Registry und Filter nach Scopes. Ein Token ohne `nomly:write` sieht die Schreib-Tools gar nicht.
   - `call-route.ts`, `result.ts`, `tool.ts` (`defineTool` mit `covers`)
   - `route-inventory.ts`
5. Erste Tools: `recipes_search`, `recipe_get`, `shopping_list_get`, `shopping_item_add`, `shopping_item_update`, `shopping_item_delete`.
6. Paritätstest `tests/mcp-coverage.test.ts`: Die API hat **148** Endpunkte (nicht ~185 wie geschätzt), 6 sind abgedeckt. `PENDING` listet die übrigen 142 und muss in Phase 4 leer werden.
7. Lokal Ende-zu-Ende geprüft:
   - Discovery-Dokumente
   - Autorisierung ohne Session → `/login` mit signierter Anfrage → Authentik mit gesetztem State
   - Autorisierung mit Session → `/consent` → Code → Token mit Refresh-Token
   - `tools/list` je nach Scopes
   - alle sechs Tools, einschließlich Validierungsfehler und 404 als Tool-Fehler
   - ungültiges Token → 401 mit `resource_metadata`
   - Nicht lokal testbar: CIMD (der Client-Metadaten-Fetch braucht HTTPS) und der echte Authentik-Rückweg. Beides wird mit Claude gegen Prod getestet.

### Phase 4 — Vollständiger Tool-Katalog — umgesetzt 2026-12-20
1. **69 Tools für alle 149 Endpunkte.** Durch den Laufweg aus main kam ein Endpunkt hinzu. Jeder Endpunkt gehört zu genau einem Tool, es gibt keine Ausnahmen. Ein Modul pro Bereich in `src/lib/mcp/tools/`:

   | Modul | Tools |
   |---|---|
   | `recipes` | 11 |
   | `photos` | 2 |
   | `plan` | 10 |
   | `ical` | 2 |
   | `shopping` | 18 |
   | `staples` | 3 |
   | `masterdata` | 9, jeweils mit `kind` |
   | `ingredients` | 10 |
   | `admin` | 4 |

   Gleichartige Operationen laufen über `action`/`kind`/`source`. Wo es pro Aktion Pflichtfelder gibt, prüft das Tool sie und antwortet mit 400.
2. **Scopes:**
   - Lesen und reine Vorschauen bekommen `nomly:read`. Das gilt auch für POSTs, die nichts schreiben, zum Beispiel parse, match, check und die Vorschauen.
   - Ändern bekommt `nomly:write`.
   - Benutzer und API-Tokens bekommen `nomly:admin`.
   - Lese- und Schreibzugriff liegen immer in getrennten Tools.
3. **Infrastruktur:**
   - `callRoute` kann Binärdaten senden (`rawBody`) und Bilder zurückgeben. `photo_get` liefert sie als MCP-Image-Content.
   - Der MCP-Prompt `nomly_guide` ist der Leitfaden mit Domäne und typischen Abläufen.
   - Die `INSTRUCTIONS` sind überarbeitet.
4. **Tests:**
   - `tests/_helpers/mcp.ts` stellt eine migrierte Temp-DB bereit und `callTool`. `callTool` prüft den Scope, validiert gegen das Schema und führt das Tool als Nutzer aus.
   - Jeder Bereich hat eine eigene Testdatei `tests/mcp-tools-*.test.ts`.
   - `tests/mcp-sdk.test.ts` geht durch das echte SDK: tools/list je nach Scope, tools/call und den Prompt.
   - `tests/mcp-coverage.test.ts` prüft:
     - jeder Endpunkt gehört zu genau einem Tool
     - es gibt keine erfundenen Endpunkte
     - Querverweise auf Tools in Beschreibungen, `INSTRUCTIONS` und `GUIDE` existieren
5. **Gefundene und behobene Fehler:**
   - Ein Rezept, das noch im Plan steht, zu löschen endete in einem 500 (FK `restrict`). Jetzt antwortet die Route mit 409 und einer deutschen Meldung, die UI zeigt sie an.
   - Eine Standards-Gruppe zu löschen entfernt ihre Beiträge von der Einkaufsliste, hat das aber nicht live gemeldet. Jetzt ruft die Route `publishShoppingChanged()` auf.
6. **Bewusst so gelassen:**
   - `recipe_update` und `masterdata_update` ersetzen den ganzen Datensatz, weil die Routen Upserts sind. Bei `recipe_update` erzwingt das Schema alle Felder. Bei `masterdata_update` (generisches `data`) sagt die Beschreibung, dass erst `masterdata_get` gelesen und dann alles zurückgeschickt werden soll. Echte Teil-Updates bräuchten Änderungen an den Routen.
   - Zwei Endpunkte löschen dieselbe manuelle Menge: `DELETE /shopping/items/[id]/amount?amountId=` und `/manual/[amountId]`. Sie sind als zwei Aktionen abgebildet.
   - Die Routen für Einträge in Standards-Gruppen ignorieren die Gruppen-ID im Pfad.
   - Die PATCH-Route für Zutaten kennt `isEquipment` nicht, nur die Anlage.

### Phase 5 — Härtung und Betrieb — umgesetzt 2026-12-20 (Deploy offen)
1. **Token-Lebensdauern** stehen ausdrücklich in `mcp()`: Access-Token 1 h, Refresh-Token 30 Tage. Das sind die Defaults von better-auth.
2. **Verbundene Apps** unter `/einstellungen/verbundene-apps`:
   - Die Seite listet die Grants (`oauth_consent` + `oauth_client`) des angemeldeten Nutzers.
   - „Trennen“ löscht Consent, Refresh-Tokens und gespeicherte Access-Tokens der App für diesen Nutzer. Das eingebaute `/oauth2/delete-consent` von better-auth hätte die Refresh-Tokens stehen lassen.
   - Service: `src/lib/auth/connected-apps.ts`. Routen: `GET /api/v1/connected-apps` und `DELETE /api/v1/connected-apps/[id]`.
   - Die Routen stehen bewusst in `NOT_OVER_MCP`: Eine App soll Grants nicht verwalten.
3. **Sofortiger Widerruf:** `/api/mcp` prüft nach der Token-Prüfung bei jedem Request, ob der Grant `(sub, azp)` noch besteht (`serveVerified` in `handler.ts`). Fehlt er, weil die App getrennt oder der Nutzer gelöscht wurde, kommt ein 401 mit `invalid_token` und `resource_metadata`. Das gilt auch für ein JWT, das noch nicht abgelaufen ist.
4. **Logging:** pro Tool-Aufruf eine JSON-Zeile `{"mcp":"tool",tool,userId,clientId,ms,outcome,status}`, abgewiesene Requests als `{"mcp":"rejected",…}`. Argumente und Ergebnisse werden nie geloggt (`src/lib/mcp/log.ts`).
5. **Doku:**
   - `docs/mcp.md`: Clients verbinden, Scopes, Tokens und Widerruf, Tools, Logs, Authentik, Discovery.
   - Hinweise in `AGENTS.md` (Paritätstest bei neuen Routen) und im README.
   - Auf der Einstellungsseite steht nicht mehr „mit letztem Login“; das Feld gibt es seit Phase 1 nicht mehr.
6. **Tests:** `tests/mcp-connected-apps.test.ts` deckt ab:
   - Auflisten und Trennen samt Tokens; fremde Grants bleiben unberührt.
   - Die Routen für den angemeldeten Nutzer.
   - Einen Widerruf trotz gültigem Token, auch nach Löschen des Nutzers.

   Der Logging-Test in `tests/mcp-sdk.test.ts` prüft, dass keine Argumente in der Logzeile landen.
7. **Offen:** Deploy über die bestehende Pipeline (Push auf main → Image → Arcane). Vorher die Prod-DB sichern, denn die Migrationen `0059` bis `0061` laufen im Entrypoint. Danach Claude.ai und Claude Code gegen Prod verbinden (CIMD und echter Authentik-Rückweg).


## Verworfene Alternativen zur Nutzerübernahme
- **Nutzer beim ersten Aufruf über das alte iron-session-Cookie korrigieren:** Das Cookie enthält `sub` und `email`, die Zuordnung wäre also möglich. Dafür müsste `email` aber nach der Migration eine Zeit lang leer sein dürfen, entgegen dem Standard-Schema. iron-session bliebe als Übergangscode im Proxy, die Session müsste über better-auth-Interna erzeugt werden, und Geräte ohne gültiges Cookie bräuchten trotzdem einen zweiten Weg.
- **Beim Authentik-Login über den Namen zuordnen:** Der Name ist nicht eindeutig und in Authentik änderbar. Jedes Konto mit passendem Namen würde den Nutzer übernehmen. Der Login liefert ohnehin den eindeutigen `sub`, und die vorab angelegte `account`-Zeile ordnet darüber sicher zu. Was dabei fehlt, ist nur die E-Mail für die Zeit bis zum ersten Login, und die liefert Phase 1a.

## Risiken
- **Next-Kontext beim In-Process-Aufruf** (A7): Falls `headers()`/`cookies()` innerhalb des MCP-Handlers Probleme machen, ist der Fallback, die betroffenen Routen in die Teile „Parse/Validate“ und „Execute“ aufzuspalten und `execute` aus dem Tool aufzurufen. Phase 0 klärt das.
- **Umbau der `user`-Tabelle** (A1): Geht die Zuordnung `sub` → `account` schief, legt better-auth beim ersten Login neue Nutzer an, und Favoriten und Einkaufshistorie wären verwaist. Abhilfe: die Migration auf einer Prod-Kopie testen und in Phase 0 prüfen, dass better-auth ein Login über `(providerId, accountId)` zuordnet. Die echten E-Mail-Adressen aus Phase 1a sichern zusätzlich ab, falls better-auth stattdessen über die E-Mail zuordnet.
- **Auth-Umbau berührt jede Anfrage:** Phase 1 wird separat ausgeliefert und stabilisiert, bevor der MCP-Server kommt.
- **Offline/PWA:** Der Service Worker und `request-guard.tsx` (Reload-Loop-Schutz) hängen am 401 mit `x-nomly-reauth`. Dieses Verhalten bleibt, die E2E-Specs für 503/401 müssen grün bleiben.
- **better-auth 1.7 ist jung** (CIMD/MCP-Profil 2026-07-28): Versionen exakt pinnen.
