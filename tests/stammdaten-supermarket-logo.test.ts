import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const tempDir = mkdtempSync(join(tmpdir(), "nomly-supermarket-logo-"));
process.env.DATABASE_URL = join(tempDir, "test.db");

{
  const sqlite = new Database(process.env.DATABASE_URL);
  migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" });
  sqlite.close();
}

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const LOGO = "photos/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0.webp";
const OTHER_LOGO = "photos/ffffffff-4f50-6172-8394-a5b6c7d8e9f0.webp";

async function service() {
  return import("@/lib/stammdaten/supermarket/service");
}

beforeEach(async () => {
  const schema = await import("@/db/schema");
  const { db } = await import("@/db");
  db.delete(schema.supermarketCategory).run();
  db.delete(schema.supermarket).run();
});

describe("supermarket logo", () => {
  it("stores the logo on create and lists it", async () => {
    const s = await service();
    const created = s.createSupermarket({ name: "Rewe", orderedCategoryIds: [], logoPath: LOGO });
    expect(created.logoPath).toBe(LOGO);
    expect(s.listSupermarkets().find((r) => r.id === created.id)?.logoPath).toBe(LOGO);
  });

  it("defaults to no logo", async () => {
    const s = await service();
    expect(s.createSupermarket({ name: "Aldi", orderedCategoryIds: [] }).logoPath).toBeNull();
  });

  it("leaves the logo alone when an update omits it, replaces or removes it otherwise", async () => {
    const s = await service();
    const { id } = s.createSupermarket({ name: "Edeka", orderedCategoryIds: [], logoPath: LOGO });
    expect(s.updateSupermarket(id, { name: "Edeka", orderedCategoryIds: [] }).logoPath).toBe(LOGO);
    expect(
      s.updateSupermarket(id, { name: "Edeka", orderedCategoryIds: [], logoPath: OTHER_LOGO })
        .logoPath,
    ).toBe(OTHER_LOGO);
    expect(
      s.updateSupermarket(id, { name: "Edeka", orderedCategoryIds: [], logoPath: null }).logoPath,
    ).toBeNull();
  });

  it("rejects a path that isn't a stored photo", async () => {
    const s = await service();
    expect(() =>
      s.createSupermarket({ name: "Lidl", orderedCategoryIds: [], logoPath: "../etc/passwd" }),
    ).toThrow(s.SupermarketStammdatenError);
  });
});

describe("supermarket subtitle and colors", () => {
  it("stores, normalizes, keeps and clears them", async () => {
    const s = await service();
    const created = s.createSupermarket({
      name: "Rewe City",
      orderedCategoryIds: [],
      subtitle: "  Am   Bahnhof ",
      bgColor: "#CC0000",
      textColor: "#ffffff",
    });
    expect(created).toMatchObject({
      subtitle: "Am Bahnhof",
      bgColor: "#cc0000",
      textColor: "#ffffff",
    });
    // Omitted on update: unchanged.
    expect(s.updateSupermarket(created.id, { name: "Rewe City", orderedCategoryIds: [] }))
      .toMatchObject({ subtitle: "Am Bahnhof", bgColor: "#cc0000" });
    // Empty / null: cleared.
    expect(
      s.updateSupermarket(created.id, {
        name: "Rewe City",
        orderedCategoryIds: [],
        subtitle: "",
        bgColor: null,
        textColor: "",
      }),
    ).toMatchObject({ subtitle: null, bgColor: null, textColor: null });
  });

  it("rejects a color that isn't #rrggbb and an overlong subtitle", async () => {
    const s = await service();
    expect(() =>
      s.createSupermarket({ name: "A", orderedCategoryIds: [], bgColor: "red" }),
    ).toThrow(s.SupermarketStammdatenError);
    expect(() =>
      s.createSupermarket({ name: "B", orderedCategoryIds: [], subtitle: "x".repeat(41) }),
    ).toThrow(s.SupermarketStammdatenError);
  });
});

describe("supermarket logo scale", () => {
  it("stores 100 (edge to edge), keeps it when omitted, clears with null", async () => {
    const s = await service();
    const { id, logoScale } = s.createSupermarket({
      name: "Penny",
      orderedCategoryIds: [],
      logoScale: 100,
    });
    expect(logoScale).toBe(100);
    expect(s.updateSupermarket(id, { name: "Penny", orderedCategoryIds: [] }).logoScale).toBe(100);
    expect(
      s.updateSupermarket(id, { name: "Penny", orderedCategoryIds: [], logoScale: null })
        .logoScale,
    ).toBeNull();
  });

  it("accepts zooming in past 100 (cropping the logo's own margin)", async () => {
    const s = await service();
    expect(
      s.createSupermarket({ name: "Netto", orderedCategoryIds: [], logoScale: 150 }).logoScale,
    ).toBe(150);
  });

  it("rejects values outside min…max", async () => {
    const s = await service();
    for (const logoScale of [10, 201, 50.5]) {
      expect(() =>
        s.createSupermarket({ name: `X${logoScale}`, orderedCategoryIds: [], logoScale }),
      ).toThrow(s.SupermarketStammdatenError);
    }
  });
});
