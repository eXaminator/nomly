import { callTool, isOffered } from "./_helpers/mcp";
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";

/** The ingredient (article) tools, run in-process against a temp DB. */

let tomateId: number;
let zwiebelId: number;
let glasId: number;
let grammId: number;

async function unitId(name: string, dimension: "mass" | "volume" | "count") {
  const { db } = await import("@/db");
  const { unit } = await import("@/db/schema");
  db.insert(unit).values({ name, dimension }).onConflictDoNothing().run();
  return db.select({ id: unit.id }).from(unit).where(eq(unit.name, name)).get()!.id;
}

describe("MCP ingredient tools", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const { db } = await import("@/db");
    const { ingredient, ingredientAlias } = await import("@/db/schema");
    tomateId = db.insert(ingredient).values({ name: "Tomate" }).returning().get().id;
    zwiebelId = db.insert(ingredient).values({ name: "Zwiebel" }).returning().get().id;
    db.insert(ingredient).values({ name: "Zwiebeln" }).run();
    db.insert(ingredientAlias).values({ ingredientId: tomateId, name: "Tomaten" }).run();
    glasId = await unitId("Glas", "count");
    grammId = await unitId("g", "mass");
  });

  it("searches articles by name and alias", async () => {
    const res = await callTool("ingredient_search", { query: "tomat" }, { scopes: ["nomly:read"] });
    expect(res.isError).toBeFalsy();
    const items = (res.json as { items: { ingredientId: number; name: string }[] }).items;
    expect(items.some((i) => i.ingredientId === tomateId)).toBe(true);
  });

  it("quick-creates an article and returns an existing one for a known alias", async () => {
    const created = await callTool("ingredient_create", { name: "Kichererbsen" });
    expect(created.isError).toBeFalsy();
    expect((created.json as { name: string }).name).toBe("Kichererbsen");

    const existing = await callTool("ingredient_create", { name: "Tomaten" });
    expect((existing.json as { id: number }).id).toBe(tomateId);
  });

  it("parses a pasted block and individual lines", async () => {
    const text = await callTool("ingredient_parse", { text: "2 Tomaten\n1 Zwiebel" });
    expect(text.isError).toBeFalsy();
    const items = (text.json as { items: { ingredientId: number | null; quantity: number }[] }).items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ ingredientId: tomateId, quantity: 2 });

    const lines = await callTool("ingredient_parse", { mode: "lines", lines: ["3 Zwiebel"] });
    expect(lines.isError).toBeFalsy();
    const results = (lines.json as { results: { ingredientId: number | null }[][] }).results;
    expect(results).toHaveLength(1);
    expect(results[0][0].ingredientId).toBe(zwiebelId);
  });

  it("rejects a parse call without the field its mode needs", async () => {
    const res = await callTool("ingredient_parse", { mode: "lines", text: "2 Tomaten" });
    expect(res.isError).toBe(true);
    expect(res.text).toContain("400");
    expect(res.text).toContain("lines");
  });

  it("matches one line against the catalog", async () => {
    const res = await callTool("ingredient_match", { text: "2 Tomaten, gewürfelt" });
    const matches = (res.json as { matches: { ingredientId: number }[] }).matches;
    expect(matches[0].ingredientId).toBe(tomateId);
  });

  it("reports which names would be created as new articles", async () => {
    const res = await callTool("ingredient_check", { names: ["tomaten", "Drachenfrucht", "drachenfrucht"] });
    expect(res.json).toEqual({ newNames: ["Drachenfrucht"] });
  });

  it("answers similar, usage, alias collisions and merge proposals", async () => {
    const similar = await callTool("ingredient_similar", { id: zwiebelId, limit: 5 });
    expect(similar.isError).toBeFalsy();
    expect(Array.isArray((similar.json as { items: unknown[] }).items)).toBe(true);

    const usage = await callTool("ingredient_usage", { name: "Tomaten" });
    expect(usage.json).toMatchObject({
      match: "match",
      ingredient: { id: tomateId },
      onShoppingList: false,
      upcomingMeals: [],
    });

    const collisions = await callTool("ingredient_alias_collisions", { name: "Tomaten" });
    const hits = (collisions.json as { collisions: { ingredientId?: number; id?: number }[] }).collisions;
    expect(hits.length).toBeGreaterThan(0);
    const excluded = await callTool("ingredient_alias_collisions", { name: "Tomaten", excludeId: tomateId });
    expect((excluded.json as { collisions: unknown[] }).collisions).toHaveLength(0);

    const proposals = await callTool("ingredient_merge_proposals", {});
    const clusters = (proposals.json as { clusters: { items: { id: number }[] }[] }).clusters;
    expect(clusters.some((c) => c.items.some((i) => i.id === zwiebelId))).toBe(true);
  });

  it("sets, skips, overwrites and deletes a conversion on many articles", async () => {
    const { db } = await import("@/db");
    const { ingredientUnitConversion } = await import("@/db/schema");
    const base = { fromUnitId: glasId, toUnitId: grammId, ids: [tomateId, zwiebelId] };

    const set = await callTool("ingredient_conversions", { action: "set", factor: 400, isContainer: true, ...base });
    expect(set.json).toEqual({ addedIds: [tomateId, zwiebelId], overwrittenIds: [], skippedIds: [] });

    const again = await callTool("ingredient_conversions", { action: "set", factor: 350, ...base });
    expect((again.json as { skippedIds: number[] }).skippedIds).toEqual([tomateId, zwiebelId]);

    const over = await callTool("ingredient_conversions", {
      action: "set",
      factor: 350,
      overwriteExisting: true,
      ...base,
    });
    expect((over.json as { overwrittenIds: number[] }).overwrittenIds).toEqual([tomateId, zwiebelId]);
    const row = db
      .select()
      .from(ingredientUnitConversion)
      .where(and(eq(ingredientUnitConversion.ingredientId, tomateId), eq(ingredientUnitConversion.fromUnitId, glasId)))
      .get();
    expect(row).toMatchObject({ factor: 350, toUnitId: grammId });

    const missingFactor = await callTool("ingredient_conversions", { action: "set", ...base });
    expect(missingFactor.isError).toBe(true);

    const del = await callTool("ingredient_conversions", { action: "delete", ...base });
    expect(del.json).toEqual({ deletedIds: [tomateId, zwiebelId] });
  });

  it("offers write tools only with nomly:write", async () => {
    expect(await isOffered("ingredient_create", ["nomly:read"])).toBe(false);
    expect(await isOffered("ingredient_conversions", ["nomly:read"])).toBe(false);
    expect(await isOffered("ingredient_parse", ["nomly:read"])).toBe(true);
    expect(await isOffered("ingredient_create", ["nomly:write"])).toBe(true);
  });

  it("covers only existing endpoints", async () => {
    const { apiEndpoints } = await import("@/lib/mcp/route-inventory");
    const { ingredientTools } = await import("@/lib/mcp/tools/ingredients");
    const endpoints = new Set(apiEndpoints());
    const covered = ingredientTools.flatMap((t) => t.covers);
    for (const c of covered) expect(endpoints.has(c), c).toBe(true);
    expect(new Set(covered).size).toBe(covered.length);
  });
});
