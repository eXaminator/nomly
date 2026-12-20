import { describe, it, expect, afterAll } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

/**
 * Migration 0058 hands the `user` table to better-auth. Existing users must
 * come through with the same id (as text), an Authentik `account` row built
 * from their old `sub`, and their favorites and purchases intact.
 */

const tempDir = mkdtempSync(join(tmpdir(), "nomly-ba-migration-"));
afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

/** A copy of ./drizzle that stops at migration `lastIdx`. */
function migrationsUpTo(lastIdx: number): string {
  const dir = join(tempDir, `drizzle-${lastIdx}`);
  cpSync("./drizzle", dir, { recursive: true });
  const journalPath = join(dir, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number }>;
  };
  journal.entries = journal.entries.filter((e) => e.idx <= lastIdx);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

function migrateTo(sqlite: Database.Database, folder: string): void {
  // Like scripts/migrate.mts: FKs off around the table rebuilds.
  sqlite.pragma("foreign_keys = OFF");
  migrate(drizzle(sqlite), { migrationsFolder: folder });
  sqlite.pragma("foreign_keys = ON");
}

function preBetterAuthDb(name: string): Database.Database {
  mkdirSync(tempDir, { recursive: true });
  const sqlite = new Database(join(tempDir, `${name}.db`));
  migrateTo(sqlite, migrationsUpTo(57));
  sqlite.exec(`
    INSERT INTO user (id, sub, name, email, last_login_at) VALUES
      (1, 'sub-steven', 'Steven', 'Steven@Example.test', 1700000000),
      (2, 'sub-janine', 'Janine', 'janine@example.test', 1700000100);
    INSERT INTO recipe (id, title) VALUES (10, 'A'), (11, 'B');
    INSERT INTO recipe_favorite (user_id, recipe_id) VALUES (1, 10), (2, 10), (2, 11);
    INSERT INTO ingredient (id, name) VALUES (20, 'Milch');
    INSERT INTO ingredient_purchase (ingredient_id, purchased_at, user_id) VALUES
      (20, 1700000000, 1), (20, 1700000001, NULL);
  `);
  return sqlite;
}

// Each case replays all migrations twice — far beyond the 5s default.
describe("migration 0058 (better-auth)", { timeout: 120_000 }, () => {
  it("carries users, their Authentik identity, favorites and purchases over", () => {
    const sqlite = preBetterAuthDb("ok");
    migrateTo(sqlite, "./drizzle");

    expect(sqlite.prepare("SELECT id, name, email, email_verified FROM user ORDER BY id").all()).toEqual([
      { id: "1", name: "Steven", email: "steven@example.test", email_verified: 0 },
      { id: "2", name: "Janine", email: "janine@example.test", email_verified: 0 },
    ]);
    expect(
      sqlite.prepare("SELECT user_id, provider_id, account_id FROM account ORDER BY user_id").all(),
    ).toEqual([
      { user_id: "1", provider_id: "authentik", account_id: "sub-steven" },
      { user_id: "2", provider_id: "authentik", account_id: "sub-janine" },
    ]);
    expect(
      sqlite.prepare("SELECT user_id, recipe_id FROM recipe_favorite ORDER BY user_id, recipe_id").all(),
    ).toEqual([
      { user_id: "1", recipe_id: 10 },
      { user_id: "2", recipe_id: 10 },
      { user_id: "2", recipe_id: 11 },
    ]);
    expect(
      sqlite.prepare("SELECT user_id FROM ingredient_purchase ORDER BY purchased_at").all(),
    ).toEqual([{ user_id: "1" }, { user_id: null }]);
    expect(sqlite.pragma("foreign_key_check")).toEqual([]);

    // The old identity columns are gone.
    const cols = (sqlite.prepare("PRAGMA table_info(user)").all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    expect(cols).not.toContain("sub");
    expect(cols).not.toContain("last_login_at");
    expect(cols).not.toContain("favorites_seeded_at");
    sqlite.close();
  });

  it("refuses to run while a user has no email", () => {
    const sqlite = preBetterAuthDb("no-email");
    sqlite.prepare("UPDATE user SET email = NULL WHERE id = 2").run();
    expect(() => migrateTo(sqlite, "./drizzle")).toThrow();
    // Rolled back: the old table is untouched.
    expect(sqlite.prepare("SELECT sub FROM user WHERE id = 2").get()).toEqual({ sub: "sub-janine" });
    sqlite.close();
  });
});
