/**
 * Runs before `npm run dev` (npm's `predev`): makes the dev database ready to
 * serve, because the dev server does not migrate on its own (only the Docker
 * entrypoint does).
 *
 *   - Missing or empty database: load the dev seed (a sanitized prod snapshot,
 *     see scripts/dev-seed-create.mts) or, without one, the base data. Only
 *     when empty — never overwrites what you have been working with
 *     (`npm run seed:dev:load -- --force` resets to the seed on purpose).
 *   - A database from before better-auth: placeholder emails
 *     (scripts/dev-db-prepare.mts) so migration 0058 can run.
 *   - Migrate to head.
 *
 * The database is DATABASE_URL — from the environment, else .env.local, else
 * ./data/nomly.db — the same one the dev server will open.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import nextEnv from "@next/env";
import Database from "better-sqlite3";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error: console.error });
const db = resolve(process.env.DATABASE_URL ?? "./data/nomly.db");

const run = (script: string, args: string[] = []) =>
  execFileSync(process.execPath, [script, ...args], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: db },
  });

function mainCheckout(): string {
  const commonDir = execFileSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { encoding: "utf8" },
  ).trim();
  return dirname(commonDir);
}

function isEmpty(path: string): boolean {
  if (!existsSync(path)) return true;
  const conn = new Database(path, { readonly: true });
  try {
    return (conn.prepare("SELECT count(*) AS c FROM unit").get() as { c: number }).c === 0;
  } catch {
    return true; // not migrated yet
  } finally {
    conn.close();
  }
}

if (isEmpty(db)) {
  const haveSeed = [resolve("data/dev-seed"), join(mainCheckout(), "data/dev-seed")].some((dir) =>
    existsSync(join(dir, "nomly-dev.db")),
  );
  if (haveSeed) {
    console.log(`→ empty database at ${db}, loading the dev seed`);
    run("scripts/dev-seed-load.mts");
  } else {
    console.log(`→ empty database at ${db}, no dev seed found, loading base data`);
    run("scripts/migrate.mts");
    run("scripts/seed.ts");
  }
}

run("scripts/dev-db-prepare.mts", [db]);
run("scripts/migrate.mts");
