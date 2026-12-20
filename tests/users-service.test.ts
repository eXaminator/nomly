import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const tempDir = mkdtempSync(join(tmpdir(), "nomly-users-"));
process.env.DATABASE_URL = join(tempDir, "test.db");

{
  const sqlite = new Database(process.env.DATABASE_URL);
  migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" });
  sqlite.close();
}

afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

beforeEach(async () => {
  const { db } = await import("@/db");
  const { recipe, recipeFavorite, user } = await import("@/db/schema");
  db.delete(recipeFavorite).run();
  db.delete(user).run();
  db.delete(recipe).run();
});

async function insertUser(id: string, name: string): Promise<void> {
  const { db } = await import("@/db");
  const { account, session, user } = await import("@/db/schema");
  db.insert(user).values({ id, name, email: `${id}@nomly.test` }).run();
  db.insert(account)
    .values({ id: `acc-${id}`, accountId: `sub-${id}`, providerId: "authentik", userId: id, updatedAt: new Date() })
    .run();
  db.insert(session)
    .values({
      id: `ses-${id}`,
      token: `tok-${id}`,
      userId: id,
      expiresAt: new Date(Date.now() + 60_000),
      updatedAt: new Date(),
    })
    .run();
}

describe("users service", () => {
  it("lists users by name", async () => {
    const { listUsers } = await import("@/lib/users/service");
    await insertUser("u2", "Janine");
    await insertUser("u1", "Steven");
    await insertUser("u3", "Anna");
    expect(listUsers()).toEqual([
      { id: "u3", name: "Anna" },
      { id: "u2", name: "Janine" },
      { id: "u1", name: "Steven" },
    ]);
  });

  it("removeUser deletes the user and cascades sessions, account and favorites", async () => {
    const { db } = await import("@/db");
    const { account, recipe, session } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { removeUser, listUsers } = await import("@/lib/users/service");
    const { toggleFavorite, favoriteRecipeIdsForUser } = await import("@/lib/recipes/favorites");

    await insertUser("u1", "Steven");
    const rid = db.insert(recipe).values({ title: "R" }).returning({ id: recipe.id }).all()[0].id;
    toggleFavorite("u1", rid, true, 1);
    expect(favoriteRecipeIdsForUser("u1").size).toBe(1);

    expect(removeUser("u1")).toBe(true);
    expect(listUsers()).toHaveLength(0);
    expect(favoriteRecipeIdsForUser("u1").size).toBe(0);
    expect(db.select().from(session).where(eq(session.userId, "u1")).all()).toHaveLength(0);
    expect(db.select().from(account).where(eq(account.userId, "u1")).all()).toHaveLength(0);

    expect(removeUser("u1")).toBe(false);
  });
});
