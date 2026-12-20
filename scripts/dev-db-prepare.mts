/**
 * Dev only: get a local database from before better-auth past migration 0058.
 *
 *   node scripts/dev-db-prepare.mts <path/to/db>
 *
 * 0058 moves users into better-auth's user table, which needs an email per
 * user, and aborts otherwise — on purpose, in prod every user had one first
 * (Phase 1a). Local databases (a worktree's dev DB, an old dev seed or prod
 * dump) may predate that. This brings such a database up to 0057 if needed and
 * gives every user without an email the placeholder
 * `dev-user-<id>@nomly.invalid`. Logging in through Authentik still finds the
 * user — better-auth matches the Authentik account (`sub`), not the email —
 * and then replaces the placeholder with the real address.
 *
 * Does nothing for a database that is already past 0058, empty or new. Called
 * by `npm run dev` (scripts/dev-db-setup.mts, its predev) and seed:dev:load
 * before migrating; never by the Docker entrypoint.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

/** The last migration before better-auth takes over the user table. */
const EMAIL_MIGRATION = "0057_user_email";

if (process.env.NODE_ENV === "production") {
  console.error("dev-db-prepare is for local databases only.");
  process.exit(1);
}

const target = process.argv[2];
if (!target) {
  console.error("usage: node scripts/dev-db-prepare.mts <path/to/db>");
  process.exit(2);
}
if (!existsSync(target)) process.exit(0);

type State = "nothing-to-do" | "needs-email-column" | "ready";

function inspect(): State {
  const db = new Database(target, { readonly: true });
  try {
    const tables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
        name: string;
      }>).map((t) => t.name),
    );
    // New/empty, or already migrated by better-auth (0058 created `account`).
    if (!tables.has("user") || tables.has("account")) return "nothing-to-do";
    const users = (db.prepare("SELECT count(*) AS c FROM user").get() as { c: number }).c;
    if (users === 0) return "nothing-to-do";
    const cols = (db.prepare('PRAGMA table_info("user")').all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    return cols.includes("email") ? "ready" : "needs-email-column";
  } finally {
    db.close();
  }
}

/** Run the regular migrator, but only up to and including 0057. */
function migrateUpToEmailColumn() {
  const scratch = mkdtempSync(join(tmpdir(), "nomly-migrations-"));
  try {
    cpSync(resolve("drizzle"), scratch, { recursive: true });
    const journalPath = join(scratch, "meta/_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
      entries: Array<{ tag: string }>;
    };
    const cut = journal.entries.findIndex((e) => e.tag === EMAIL_MIGRATION);
    if (cut < 0) throw new Error(`migration ${EMAIL_MIGRATION} not found`);
    journal.entries = journal.entries.slice(0, cut + 1);
    writeFileSync(journalPath, JSON.stringify(journal, null, 2));
    execFileSync(process.execPath, ["scripts/migrate.mts"], {
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: target, MIGRATIONS_FOLDER: scratch },
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

let state = inspect();
if (state === "nothing-to-do") process.exit(0);
if (state === "needs-email-column") {
  console.log(`→ ${target} predates user emails; migrating it to ${EMAIL_MIGRATION} first`);
  migrateUpToEmailColumn();
  state = inspect();
}
if (state === "ready") {
  const db = new Database(target);
  try {
    const filled = db
      .prepare(
        "UPDATE user SET email = 'dev-user-' || id || '@nomly.invalid' WHERE email IS NULL OR trim(email) = ''",
      )
      .run().changes;
    if (filled > 0) {
      console.log(
        `→ gave ${filled} user(s) without an email a placeholder (replaced by the real address on their next login)`,
      );
    }
  } finally {
    db.close();
  }
}
