/**
 * Builds the local-dev seed snapshot from a prod database dump.
 *
 *   npm run seed:dev:create [-- <path/to/prod.db>] [--out <dir>]
 *
 * Source defaults to ./data/prod/nomly.db (falling back to the main checkout's
 * data/prod when run in a worktree). A `-wal` file next to the dump is merged
 * in — SQLite's backup API reads the database the way a live connection sees
 * it, so the snapshot never misses changes that were not checkpointed yet.
 *
 * Output: <main checkout>/data/dev-seed/nomly-dev.db (+ nomly-dev.json with the
 * snapshot date the loader shifts dates from). It is prod data, so it lives in
 * the gitignored data/ dir of the main checkout — never in the repo — where
 * every worktree finds it. The snapshot keeps the prod schema level; the
 * loader migrates it to head.
 *
 * Stripped, because they are secrets or only make sense on the real server:
 *   - api_token          (token hashes)
 *   - session, verification (login sessions, OAuth state)
 *   - jwks, oauth_*      (MCP signing keys, app grants and tokens)
 *   - account tokens     (Authentik access/refresh/id tokens; the user ↔
 *                         Authentik link itself is kept)
 *   - ical_feed          (private subscription URLs + cached calendar data)
 *   - recipe.photo_path  (the photo files are not part of the DB; locally they
 *                         would only render as broken images)
 *   - supermarket.logo_path (same reason)
 * Kept: recipes, meal plans, articles, supermarkets, staples, shopping list,
 * purchase history, settings, and users + favorites (a dev login against the
 * same IdP maps to the same user, so favorites keep working).
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";

function mainCheckout(): string {
  const commonDir = execFileSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { encoding: "utf8" },
  ).trim();
  return dirname(commonDir);
}

// `--out <dir>` writes the seed elsewhere (e.g. to try the pipeline without
// replacing the real seed); the positional argument is the source dump.
const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const outArg = outIndex >= 0 ? args[outIndex + 1] : undefined;
const positional =
  outIndex >= 0 ? args.filter((_, i) => i !== outIndex && i !== outIndex + 1) : args;

function resolveSource(): string {
  const arg = positional[0];
  if (arg) return resolve(arg);
  const local = resolve("data/prod/nomly.db");
  if (existsSync(local)) return local;
  return join(mainCheckout(), "data/prod/nomly.db");
}

/** Local calendar day, YYYY-MM-DD. */
function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const OUT_DIR = outArg ? resolve(outArg) : join(mainCheckout(), "data/dev-seed");
const OUT_DB = join(OUT_DIR, "nomly-dev.db");
const OUT_META = join(OUT_DIR, "nomly-dev.json");

const source = resolveSource();
if (!existsSync(source)) {
  console.error(`No prod dump at ${source}.`);
  console.error(
    "Pull one with: scp 'docker-1:/DATA/AppData/nomly/data/nomly.db*' ./data/prod/",
  );
  process.exit(1);
}

const scratch = mkdtempSync(join(tmpdir(), "nomly-dev-seed-"));
const work = join(scratch, "seed.db");

console.log(`→ snapshotting ${source}`);
// Opening a WAL database checkpoints the WAL into the main file on close —
// that would rewrite the dump, which must stay pristine. So open a copy of the
// dump (with its -wal, if any) and back that up instead.
const copy = join(scratch, "source.db");
copyFileSync(source, copy);
if (existsSync(`${source}-wal`)) copyFileSync(`${source}-wal`, `${copy}-wal`);
const src = new Database(copy, { fileMustExist: true });
await src.backup(work);
src.close();

const db = new Database(work);
const count = (table: string): number =>
  (db.prepare(`SELECT count(*) AS c FROM "${table}"`).get() as { c: number }).c;

const integrity = db.pragma("integrity_check", { simple: true });
if (integrity !== "ok") {
  console.error(`Source failed integrity_check: ${String(integrity)}`);
  process.exit(1);
}

console.log("→ stripping secrets and server-only data");
db.transaction(() => {
  db.prepare("DELETE FROM api_token").run();
  // better-auth tables — guarded, a dump from before them simply has none.
  const tables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
      name: string;
    }>).map((t) => t.name),
  );
  if (tables.has("session")) db.prepare("DELETE FROM session").run();
  if (tables.has("verification")) db.prepare("DELETE FROM verification").run();
  // MCP / OAuth server state: the JWT signing keys and every grant and token
  // issued to apps like Claude. None of it is valid against a dev server
  // (other BASE_URL, other secret), and the keys and tokens are secrets.
  for (const table of [
    "oauth_access_token",
    "oauth_refresh_token",
    "oauth_consent",
    "oauth_client_resource",
    "oauth_client",
    "oauth_resource",
    "oauth_client_assertion",
    "jwks",
  ]) {
    if (tables.has(table)) db.prepare(`DELETE FROM "${table}"`).run();
  }
  if (tables.has("account")) {
    db.prepare(
      "UPDATE account SET access_token = NULL, refresh_token = NULL, id_token = NULL, access_token_expires_at = NULL, refresh_token_expires_at = NULL",
    ).run();
  }
  db.prepare("DELETE FROM ical_feed").run();
  db.prepare("UPDATE recipe SET photo_path = NULL").run();
  // Same for store logos — guarded, a dump from before the column existed
  // simply has none.
  const supermarketCols = db.prepare("PRAGMA table_info(supermarket)").all() as Array<{
    name: string;
  }>;
  if (supermarketCols.some((c) => c.name === "logo_path")) {
    db.prepare("UPDATE supermarket SET logo_path = NULL").run();
  }
})();

const counts = Object.fromEntries(
  [
    "recipe",
    "meal_plan",
    "ingredient",
    "supermarket",
    "staple_group",
    "shopping_item",
    "ingredient_purchase",
    "user",
    "recipe_favorite",
  ].map((t) => [t, count(t)]),
);

mkdirSync(dirname(OUT_DB), { recursive: true });
rmSync(OUT_DB, { force: true });
// VACUUM INTO writes a compact, single-file (rollback-journal) copy.
db.prepare("VACUUM INTO ?").run(OUT_DB);
db.close();
rmSync(scratch, { recursive: true, force: true });

const meta = {
  // Dates in the snapshot are relative to this day; the loader shifts them by
  // whole weeks so the meal plan and purchase cadence line up with "today".
  snapshotDate: isoDay(new Date()),
  counts,
};
writeFileSync(OUT_META, `${JSON.stringify(meta, null, 2)}\n`);

const kb = Math.round(statSync(OUT_DB).size / 1024);
console.log(`→ wrote ${OUT_DB} (${kb} KB) and ${OUT_META}`);
console.log(JSON.stringify(counts, null, 2));
