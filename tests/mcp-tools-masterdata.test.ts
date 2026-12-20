import { callTool, isOffered } from "./_helpers/mcp";
import { describe, it, expect } from "vitest";

type Item = { id: number; name: string };

async function create(kind: string, data: Record<string, unknown>): Promise<Item> {
  const r = await callTool("masterdata_create", { kind, data });
  expect(r.isError, r.text).toBeFalsy();
  return r.json as Item;
}

describe("MCP master data + admin tools", { timeout: 120_000 }, () => {
  it("creates, lists, reads, updates and deletes records of every kind", async () => {
    const cat = await create("category", { name: "MCP Kühlregal", aliases: ["Kühl"] });
    const unit = await create("unit", { name: "MCP Becher", dimension: "count", baseUnitId: null, factor: 1 });
    const tag = await create("tag", { name: "MCP schnell" });
    const quant = await create("quantifier", { name: "MCP eine Handvoll", value: null });
    const store = await create("supermarket", { name: "MCP Markt", orderedCategoryIds: [cat.id] });
    const art = await create("ingredient", {
      name: "MCP Joghurt",
      defaultCategoryId: cat.id,
      excludeFromShoppingList: false,
      dietaryClass: "vegetarian",
      defaultUnitId: unit.id,
    });

    const list = await callTool("masterdata_list", { kind: "ingredient", q: "MCP Jog" }, { scopes: ["nomly:read"] });
    expect((list.json as { items: Item[] }).items.map((i) => i.id)).toContain(art.id);

    const got = await callTool("masterdata_get", { kind: "category", id: cat.id }, { scopes: ["nomly:read"] });
    expect(got.json).toMatchObject({ id: cat.id, name: "MCP Kühlregal", aliases: ["Kühl"] });

    const upd = await callTool("masterdata_update", {
      kind: "tag",
      id: tag.id,
      data: { name: "MCP sehr schnell" },
    });
    expect(upd.isError, upd.text).toBeFalsy();
    const tagAfter = await callTool("masterdata_get", { kind: "tag", id: tag.id });
    expect(tagAfter.json).toMatchObject({ name: "MCP sehr schnell" });

    const walk = await callTool("masterdata_get", { kind: "supermarket", id: store.id, walkOrder: true });
    expect(walk.json).toMatchObject({ items: [], correctedAt: null });

    const impact = await callTool("masterdata_impact", { kind: "unit", ids: [unit.id] }, { scopes: ["nomly:read"] });
    expect((impact.json as { items: Array<{ id: number }> }).items[0].id).toBe(unit.id);

    const del = await callTool("masterdata_delete", { kind: "quantifier", id: quant.id });
    expect(del.isError, del.text).toBeFalsy();
    const gone = await callTool("masterdata_get", { kind: "quantifier", id: quant.id });
    expect(gone.isError).toBe(true);
    expect(gone.text).toContain("HTTP 404");
  });

  it("serves the picker lookups and the quick category create", async () => {
    const quick = await callTool("masterdata_create", { kind: "category", quickCategoryName: "MCP Schnellregal" });
    expect(quick.json).toMatchObject({ name: "MCP Schnellregal" });

    const cats = await callTool("masterdata_lookup", { kind: "category", q: "Schnellregal" }, { scopes: ["nomly:read"] });
    expect((cats.json as { items: Item[] }).items.map((i) => i.name)).toContain("MCP Schnellregal");

    await create("tag", { name: "MCP Lookup-Tag" });
    const tags = await callTool("masterdata_lookup", { kind: "tag" });
    expect((tags.json as { tags: string[] }).tags).toContain("MCP Lookup-Tag");

    for (const kind of ["unit", "quantifier"]) {
      const r = await callTool("masterdata_lookup", { kind });
      expect(r.isError, r.text).toBeFalsy();
      expect(Array.isArray((r.json as { items: unknown[] }).items)).toBe(true);
    }
    const aliases = await callTool("masterdata_lookup", { kind: "unit", unitAliases: true });
    expect(aliases.isError, aliases.text).toBeFalsy();
  });

  it("merges duplicates and bulk-changes articles", async () => {
    const winner = await create("tag", { name: "MCP vegetarisch" });
    const loser = await create("tag", { name: "MCP veggie" });
    const merged = await callTool("masterdata_merge", { kind: "tag", winnerId: winner.id, loserIds: [loser.id] });
    expect(merged.isError, merged.text).toBeFalsy();
    expect((await callTool("masterdata_get", { kind: "tag", id: loser.id })).isError).toBe(true);

    const a = await create("ingredient", {
      name: "MCP Bulk A",
      defaultCategoryId: null,
      excludeFromShoppingList: false,
      dietaryClass: null,
    });
    const b = await create("ingredient", {
      name: "MCP Bulk B",
      defaultCategoryId: null,
      excludeFromShoppingList: false,
      dietaryClass: null,
    });
    const bulk = await callTool("masterdata_bulk", {
      kind: "ingredient",
      ids: [a.id, b.id],
      data: { patch: { dietaryClass: "vegan" } },
    });
    expect(bulk.isError, bulk.text).toBeFalsy();
    const after = await callTool("masterdata_get", { kind: "ingredient", id: b.id });
    expect(after.json).toMatchObject({ dietaryClass: "vegan" });
  });

  it("refuses invalid input", async () => {
    // The route's own validation answers 400.
    const bad = await callTool("masterdata_create", { kind: "unit", data: { name: "x" } });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("HTTP 400");
    // Per-action requirements checked in the tool.
    const noData = await callTool("masterdata_create", { kind: "tag" });
    expect(noData.text).toContain("data is required");
    const wrongKind = await callTool("masterdata_get", { kind: "tag", id: 1, walkOrder: true });
    expect(wrongKind.text).toContain("only for kind supermarket");
    // Kinds without merge/bulk are not in the enum.
    const noMerge = await callTool("masterdata_merge", { kind: "quantifier", winnerId: 1, loserIds: [2] });
    expect(noMerge.text).toContain("invalid arguments");
    const noToken = await callTool("admin_api_tokens", { action: "revoke" });
    expect(noToken.text).toContain("revoke needs id");
  });

  it("offers each tool only to its scope", async () => {
    for (const name of ["masterdata_list", "masterdata_lookup", "masterdata_get", "masterdata_impact"]) {
      expect(await isOffered(name, ["nomly:read"])).toBe(true);
    }
    for (const name of [
      "masterdata_create",
      "masterdata_update",
      "masterdata_delete",
      "masterdata_merge",
      "masterdata_bulk",
    ]) {
      expect(await isOffered(name, ["nomly:read"])).toBe(false);
      expect(await isOffered(name, ["nomly:write"])).toBe(true);
    }
    for (const name of ["admin_users_list", "admin_user_delete", "admin_api_tokens_list", "admin_api_tokens"]) {
      expect(await isOffered(name, ["nomly:read", "nomly:write"])).toBe(false);
      expect(await isOffered(name, ["nomly:admin"])).toBe(true);
    }
  });

  it("manages users and API tokens with the admin scope", async () => {
    const admin = { scopes: ["nomly:admin"] };
    const { db } = await import("@/db");
    const { user } = await import("@/db/schema");
    db.insert(user).values({ id: "u-mcp-gone", name: "Weg", email: "weg@nomly.test" }).run();

    const users = await callTool("admin_users_list", {}, admin);
    expect((users.json as { items: Array<{ id: string }> }).items.map((u) => u.id)).toContain("u-mcp-gone");
    expect((await callTool("admin_user_delete", { id: "u-mcp-gone" }, admin)).isError).toBeFalsy();
    const again = await callTool("admin_user_delete", { id: "u-mcp-gone" }, admin);
    expect(again.text).toContain("HTTP 404");

    const created = await callTool("admin_api_tokens", { action: "create", name: "MCP Skript" }, admin);
    const minted = created.json as { id: number; token: string; scope: string };
    expect(minted.token.length).toBeGreaterThan(20);
    expect(minted.scope).toBe("full");

    const listed = await callTool("admin_api_tokens_list", {}, admin);
    const tokens = (listed.json as { tokens: Array<{ id: number; token?: string }> }).tokens;
    expect(tokens.find((t) => t.id === minted.id)).toBeDefined();
    expect(tokens.every((t) => t.token === undefined)).toBe(true);

    expect((await callTool("admin_api_tokens", { action: "revoke", id: minted.id }, admin)).isError).toBeFalsy();
    const relisted = await callTool("admin_api_tokens_list", {}, admin);
    expect((relisted.json as { tokens: Array<{ id: number }> }).tokens.some((t) => t.id === minted.id)).toBe(false);
  });

  it("covers only endpoints that exist", async () => {
    const { apiEndpoints } = await import("@/lib/mcp/route-inventory");
    const { masterdataTools } = await import("@/lib/mcp/tools/masterdata");
    const { adminTools } = await import("@/lib/mcp/tools/admin");
    const endpoints = new Set(apiEndpoints());
    const covered = [...masterdataTools, ...adminTools].flatMap((t) => t.covers);
    expect(covered.filter((c) => !endpoints.has(c))).toEqual([]);
    expect(new Set(covered).size).toBe(covered.length);
  });
});
