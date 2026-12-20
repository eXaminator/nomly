import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const tempDir = mkdtempSync(join(tmpdir(), "nomly-principal-"));
process.env.DATABASE_URL = join(tempDir, "test.db");

{
  const sqlite = new Database(process.env.DATABASE_URL);
  migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" });
  sqlite.close();
}

afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

// Imports a route module — slow under a full parallel run.
describe("getCurrentUser inside runAsPrincipal", { timeout: 30_000 }, () => {
  it("answers with the principal's user, without a request or session", async () => {
    const { db } = await import("@/db");
    const { recipe, user } = await import("@/db/schema");
    const { runAsPrincipal } = await import("@/lib/auth/principal");
    const { getCurrentUser } = await import("@/lib/users/current");
    db.insert(user).values({ id: "u-janine", name: "Janine", email: "janine@nomly.test" }).run();

    const principal = { userId: "u-janine", scopes: ["nomly:read"], clientId: "c" };
    const me = await runAsPrincipal(principal, () => getCurrentUser());
    expect(me).toEqual({ id: "u-janine", name: "Janine", email: "janine@nomly.test" });

    // A route handler that resolves the user acts for the principal.
    const rid = db.insert(recipe).values({ title: "R" }).returning({ id: recipe.id }).all()[0].id;
    const { PATCH } = await import("@/app/api/v1/recipes/[id]/favorite/route");
    const res = await runAsPrincipal(principal, () =>
      PATCH(
        new Request(`http://test/api/v1/recipes/${rid}/favorite`, {
          method: "PATCH",
          body: JSON.stringify({ favorite: true }),
        }),
        { params: Promise.resolve({ id: String(rid) }) },
      ),
    );
    expect(res.status).toBe(200);
    const { favoriteRecipeIdsForUser } = await import("@/lib/recipes/favorites");
    expect([...favoriteRecipeIdsForUser("u-janine")]).toEqual([rid]);
  });

  it("is null for a principal whose user no longer exists", async () => {
    const { runAsPrincipal } = await import("@/lib/auth/principal");
    const { getCurrentUser } = await import("@/lib/users/current");
    const me = await runAsPrincipal({ userId: "gone", scopes: [], clientId: "c" }, () =>
      getCurrentUser(),
    );
    expect(me).toBeNull();
  });
});
