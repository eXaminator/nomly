import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const tempDir = mkdtempSync(join(tmpdir(), "nomly-walk-"));
process.env.DATABASE_URL = join(tempDir, "test.db");

{
  const sqlite = new Database(process.env.DATABASE_URL);
  migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" });
  sqlite.close();
}

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const NOW = 1_800_000_000;
const DAY = 24 * 60 * 60;

type Ctx = { storeId: number; otherStoreId: number; ids: Record<string, number> };

async function seed(): Promise<Ctx> {
  const { db } = await import("@/db");
  const s = await import("@/db/schema");
  db.delete(s.supermarketWalkCorrection).run();
  db.delete(s.ingredientPurchase).run();
  db.delete(s.ingredient).run();
  db.delete(s.category).run();
  db.delete(s.supermarket).run();

  const [store, other] = db
    .insert(s.supermarket)
    .values([{ name: "Edeka" }, { name: "Aldi" }])
    .returning({ id: s.supermarket.id })
    .all();
  const [obst] = db
    .insert(s.category)
    .values([{ name: "Obst" }])
    .returning({ id: s.category.id })
    .all();
  const rows = db
    .insert(s.ingredient)
    .values([
      { name: "Apfel", defaultCategoryId: obst.id },
      { name: "Brot" },
      { name: "Milch" },
      { name: "Salz" },
    ])
    .returning({ id: s.ingredient.id, name: s.ingredient.name })
    .all();
  const ids = Object.fromEntries(rows.map((r) => [r.name, r.id]));
  // Two trips at Edeka: Apfel → Brot → Milch; Salz overlooked to the end.
  for (const start of [NOW - 3 * DAY, NOW - 2 * DAY]) {
    db.insert(s.ingredientPurchase)
      .values(
        ["Apfel", "Brot", "Milch", "Salz"].map((n, i) => ({
          ingredientId: ids[n],
          supermarketId: store.id,
          purchasedAt: start + i * 60,
        })),
      )
      .run();
  }
  return { storeId: store.id, otherStoreId: other.id, ids };
}

let ctx: Ctx;
beforeEach(async () => {
  ctx = await seed();
});

describe("walk corrections in the DB", () => {
  it("lists the full learned walk with names and categories", async () => {
    const { loadWalkOrder } = await import("@/lib/shopping/learned-order-db");
    const walk = loadWalkOrder(ctx.storeId, NOW);
    expect(walk.correctedAt).toBeNull();
    expect(walk.items.map((i) => i.name)).toEqual(["Apfel", "Brot", "Milch", "Salz"]);
    expect(walk.items[0].categoryName).toBe("Obst");
    expect(loadWalkOrder(ctx.otherStoreId, NOW).items).toEqual([]);
  });

  it("a saved correction becomes the store's order, and only that store's", async () => {
    const { loadLearnedOrders, loadWalkOrder, saveWalkCorrection } = await import(
      "@/lib/shopping/learned-order-db"
    );
    const { Apfel, Brot, Milch, Salz } = ctx.ids;
    saveWalkCorrection(ctx.storeId, [Apfel, Salz, Brot, Milch], [Salz], null, NOW - DAY);

    const walk = loadWalkOrder(ctx.storeId, NOW);
    expect(walk.items.map((i) => i.name)).toEqual(["Apfel", "Salz", "Brot", "Milch"]);
    expect(walk.correctedAt).toBe(NOW - DAY);

    const learned = loadLearnedOrders(NOW).get(ctx.storeId)!;
    const ranked = [...learned.ingredients]
      .sort((a, b) => a.score - b.score)
      .map((e) => e.ingredientId);
    expect(ranked).toEqual([Apfel, Salz, Brot, Milch]);
    expect(loadLearnedOrders(NOW).has(ctx.otherStoreId)).toBe(false);
  });

  it("gives a store with only a correction a learned order", async () => {
    const { loadLearnedOrders, saveWalkCorrection } = await import(
      "@/lib/shopping/learned-order-db"
    );
    const { Apfel, Brot, Milch } = ctx.ids;
    saveWalkCorrection(ctx.otherStoreId, [Milch, Brot, Apfel], [Milch, Brot, Apfel], null, NOW - DAY);
    const learned = loadLearnedOrders(NOW).get(ctx.otherStoreId);
    expect(learned?.ingredients.map((e) => e.ingredientId)).toEqual([Milch, Brot, Apfel]);
  });

  it("drops unknown ids and ignores a correction of fewer than two articles", async () => {
    const { db } = await import("@/db");
    const s = await import("@/db/schema");
    const { saveWalkCorrection } = await import("@/lib/shopping/learned-order-db");
    saveWalkCorrection(ctx.storeId, [ctx.ids.Apfel, 999_999], [ctx.ids.Apfel], null, NOW);
    expect(db.select().from(s.supermarketWalkCorrection).all()).toEqual([]);
    saveWalkCorrection(ctx.storeId, [ctx.ids.Brot, 999_999, ctx.ids.Apfel], [ctx.ids.Brot], null, NOW);
    expect(
      db.select().from(s.supermarketWalkCorrectionItem).all().map((r) => r.ingredientId),
    ).toEqual([ctx.ids.Brot, ctx.ids.Apfel]);
  });

  it("stores which articles were moved and saves nothing without a move", async () => {
    const { db } = await import("@/db");
    const s = await import("@/db/schema");
    const { saveWalkCorrection } = await import("@/lib/shopping/learned-order-db");
    const { Apfel, Brot, Milch } = ctx.ids;
    saveWalkCorrection(ctx.storeId, [Apfel, Brot, Milch], [], null, NOW);
    expect(db.select().from(s.supermarketWalkCorrection).all()).toEqual([]);
    saveWalkCorrection(ctx.storeId, [Apfel, Milch, Brot], [Milch], null, NOW);
    expect(
      db
        .select()
        .from(s.supermarketWalkCorrectionItem)
        .all()
        .map((r) => [r.ingredientId, r.moved]),
    ).toEqual([
      [Apfel, false],
      [Milch, true],
      [Brot, false],
    ]);
  });

  it("reports strength, evidence and neighbour relations per article", async () => {
    const { loadWalkOrder } = await import("@/lib/shopping/learned-order-db");
    const walk = loadWalkOrder(ctx.storeId, NOW);
    expect(walk.items[0]).toMatchObject({ name: "Apfel", relation: null, strength: 0 });
    expect(walk.items[1]).toMatchObject({ name: "Brot", relation: "observed", evidence: 6 });
  });

  it("a deleted article drops out, a deleted store takes its corrections along", async () => {
    const { db } = await import("@/db");
    const s = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { loadWalkOrder, saveWalkCorrection } = await import(
      "@/lib/shopping/learned-order-db"
    );
    const { Apfel, Brot, Milch, Salz } = ctx.ids;
    saveWalkCorrection(ctx.storeId, [Salz, Apfel, Brot, Milch], [Salz], null, NOW - DAY);
    db.delete(s.ingredient).where(eq(s.ingredient.id, Salz)).run();
    expect(loadWalkOrder(ctx.storeId, NOW).items.map((i) => i.name)).toEqual([
      "Apfel",
      "Brot",
      "Milch",
    ]);
    db.delete(s.supermarket).where(eq(s.supermarket.id, ctx.storeId)).run();
    expect(db.select().from(s.supermarketWalkCorrection).all()).toEqual([]);
    expect(db.select().from(s.supermarketWalkCorrectionItem).all()).toEqual([]);
  });
});
