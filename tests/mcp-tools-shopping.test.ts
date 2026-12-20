import { callTool, isOffered } from "./_helpers/mcp";
import { beforeAll, describe, expect, it } from "vitest";

type Item = {
  id: number;
  refId: number;
  name: string;
  amounts: Array<{ quantity: number | null; unitId: number | null; manualAmountId: number | null }>;
  sources: Array<{ sourceId: number; mealPlanId: number | null; recipeId: number | null }>;
  stapleSources: Array<{ sourceId: number; stapleGroupId: number | null }>;
  manualAmounts: Array<{ id: number; quantity: number | null }>;
  stock: { quantity: number | null } | null;
  skippedAt: Array<{ supermarketId: number; on: string }>;
  unavailableSupermarketIds: number[];
};

const fx = {
  unitId: 0,
  storeId: 0,
  brot: 0,
  milch: 0,
  butter: 0,
  kaese: 0,
  recipeId: 0,
  recipeIngredientId: 0,
  mealPlanId: 0,
};

async function listItems(): Promise<Item[]> {
  const res = await callTool("shopping_list_get");
  expect(res.isError).toBeFalsy();
  return (res.json as { items: Item[] }).items;
}

async function itemFor(ingredientId: number): Promise<Item | undefined> {
  return (await listItems()).find((i) => i.refId === ingredientId);
}

describe("MCP shopping + staple tools", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const { db } = await import("@/db");
    const s = await import("@/db/schema");
    fx.unitId = db
      .insert(s.unit)
      .values({ name: "mcp-stk", dimension: "count", baseUnitId: null, factor: 1 })
      .returning({ id: s.unit.id })
      .all()[0].id;
    fx.storeId = db
      .insert(s.supermarket)
      .values({ name: "MCP-Markt" })
      .returning({ id: s.supermarket.id })
      .all()[0].id;
    const ing = (name: string) =>
      db.insert(s.ingredient).values({ name }).returning({ id: s.ingredient.id }).all()[0].id;
    fx.brot = ing("MCP-Brot");
    fx.milch = ing("MCP-Milch");
    fx.butter = ing("MCP-Butter");
    fx.kaese = ing("MCP-Käse");
    fx.recipeId = db
      .insert(s.recipe)
      .values({ title: "MCP-Toast", servings: 2 })
      .returning({ id: s.recipe.id })
      .all()[0].id;
    const sectionId = db
      .insert(s.recipeSection)
      .values({ recipeId: fx.recipeId, title: null, instructions: "" })
      .returning({ id: s.recipeSection.id })
      .all()[0].id;
    fx.recipeIngredientId = db
      .insert(s.recipeIngredient)
      .values({ sectionId, ingredientId: fx.brot, quantity: 4, unitId: fx.unitId })
      .returning({ id: s.recipeIngredient.id })
      .all()[0].id;
    fx.mealPlanId = db
      .insert(s.mealPlan)
      .values({ recipeId: fx.recipeId, date: "2026-12-21", sortOrder: 0 })
      .returning({ id: s.mealPlan.id })
      .all()[0].id;
  });

  it("offers write tools only with nomly:write", async () => {
    for (const name of [
      "shopping_item_amounts",
      "shopping_item_skip",
      "shopping_item_stock",
      "shopping_item_replace",
      "shopping_stock_check",
      "shopping_unavailable",
      "shopping_add_from",
      "shopping_clear",
      "staple_groups_manage",
      "staple_group_items",
    ]) {
      expect(await isOffered(name, ["nomly:read"])).toBe(false);
      expect(await isOffered(name, ["nomly:write"])).toBe(true);
    }
    for (const name of [
      "shopping_summary",
      "shopping_autocomplete",
      "shopping_add_preview",
      "shopping_stock_check_preview",
      "shopping_store_availability",
      "shopping_today_meal_status",
      "staple_groups_get",
    ]) {
      expect(await isOffered(name, ["nomly:read"])).toBe(true);
    }
  });

  it("previews and adds a planned meal, then shows it in the summary", async () => {
    const preview = await callTool(
      "shopping_add_preview",
      { source: "meals", start: "2026-12-21", length: 1 },
      { scopes: ["nomly:read"] },
    );
    expect(preview.isError).toBeFalsy();
    const meals = (preview.json as { meals: Array<{ mealPlanId: number; sections: Array<{ ingredients: Array<{ recipeIngredientId: number }> }> }> }).meals;
    expect(meals).toHaveLength(1);
    expect(meals[0].sections[0].ingredients[0].recipeIngredientId).toBe(fx.recipeIngredientId);

    const added = await callTool("shopping_add_from", {
      source: "meals",
      meals: [{ mealPlanId: fx.mealPlanId, ingredients: [{ recipeIngredientId: fx.recipeIngredientId }] }],
    });
    expect(added.isError).toBeFalsy();
    const brot = await itemFor(fx.brot);
    expect(brot?.sources[0].mealPlanId).toBe(fx.mealPlanId);

    const summary = await callTool("shopping_summary", {}, { scopes: ["nomly:read"] });
    expect((summary.json as { meals: Array<{ mealPlanId: number; itemCount: number }> }).meals).toEqual([
      expect.objectContaining({ mealPlanId: fx.mealPlanId, itemCount: 1 }),
    ]);
  });

  it("requires per-source fields (validation)", async () => {
    const res = await callTool("shopping_add_from", { source: "meals" });
    expect(res.isError).toBe(true);
    expect(res.text).toContain("needs meals");
    const preview = await callTool("shopping_add_preview", { source: "meals" });
    expect(preview.isError).toBe(true);
    const bad = await callTool("shopping_item_amounts", { id: 1, action: "nope" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("invalid arguments");
  });

  it("edits an item's amounts: manual, source, total, reset", async () => {
    let brot = (await itemFor(fx.brot))!;
    const sourceId = brot.sources[0].sourceId;

    const setSource = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "set_source",
      sourceId,
      quantity: 3,
    });
    expect(setSource.isError).toBeFalsy();
    expect((setSource.json as { item: Item }).item.amounts[0].quantity).toBe(3);

    const add = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "add_manual",
      quantity: 2,
      unitId: fx.unitId,
    });
    expect(add.isError).toBeFalsy();
    brot = (add.json as { item: Item }).item;
    expect(brot.amounts[0].quantity).toBe(5);
    const manualId = brot.manualAmounts[0].id;

    const setManual = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "set_manual",
      amountId: manualId,
      quantity: 1,
    });
    expect((setManual.json as { item: Item }).item.amounts[0].quantity).toBe(4);

    const removeManual = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "remove_manual",
      amountId: manualId,
    });
    expect((removeManual.json as { item: Item }).item.manualAmounts).toEqual([]);

    const total = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "set_total",
      quantity: 6,
      unitId: fx.unitId,
    });
    expect((total.json as { item: Item }).item.amounts[0].quantity).toBe(6);

    // A second manual amount, then reset the line override by its id.
    const again = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "add_manual",
      quantity: 1,
      unitId: fx.unitId,
    });
    const againId = (again.json as { item: Item }).item.manualAmounts[0].id;
    const reset = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "reset_line",
      amountId: againId,
    });
    expect(reset.isError).toBeFalsy();
    expect((reset.json as { item: Item }).item.manualAmounts).toEqual([]);

    const missing = await callTool("shopping_item_amounts", { id: brot.id, action: "set_manual" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("needs amountId");
  });

  it("marks skip and unavailable per store, and reports store availability", async () => {
    const brot = (await itemFor(fx.brot))!;
    const skip = await callTool("shopping_item_skip", {
      id: brot.id,
      action: "mark",
      supermarketId: fx.storeId,
    });
    expect(skip.isError).toBeFalsy();
    expect((await itemFor(fx.brot))!.skippedAt).toHaveLength(1);
    await callTool("shopping_item_skip", { id: brot.id, action: "unmark", supermarketId: fx.storeId });
    expect((await itemFor(fx.brot))!.skippedAt).toEqual([]);

    await callTool("shopping_unavailable", {
      action: "mark",
      ingredientId: fx.brot,
      supermarketId: fx.storeId,
    });
    expect((await itemFor(fx.brot))!.unavailableSupermarketIds).toEqual([fx.storeId]);
    const unmark = await callTool("shopping_unavailable", {
      action: "unmark",
      ingredientId: fx.brot,
      supermarketId: fx.storeId,
    });
    expect(unmark.isError).toBeFalsy();
    expect((await itemFor(fx.brot))!.unavailableSupermarketIds).toEqual([]);

    const avail = await callTool("shopping_store_availability", {}, { scopes: ["nomly:read"] });
    expect((avail.json as { supermarkets: Array<{ id: number }> }).supermarkets).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: fx.storeId })]),
    );
    const today = await callTool("shopping_today_meal_status", {}, { scopes: ["nomly:read"] });
    expect(today.json).toHaveProperty("needsShopping");
  });

  it("sets and clears stock, previews and applies a stock check", async () => {
    const brot = (await itemFor(fx.brot))!;
    const set = await callTool("shopping_item_stock", {
      id: brot.id,
      action: "set",
      quantity: 1,
      unitId: fx.unitId,
    });
    expect(set.isError).toBeFalsy();
    expect((set.json as { item: Item }).item.stock?.quantity).toBe(1);
    const cleared = await callTool("shopping_item_stock", { id: brot.id, action: "clear" });
    expect((cleared.json as { item: Item }).item.stock).toBeNull();
    expect((await callTool("shopping_item_stock", { id: brot.id, action: "set" })).isError).toBe(true);

    const preview = await callTool(
      "shopping_stock_check_preview",
      { entries: [{ itemId: brot.id, quantity: 100, unitId: fx.unitId }] },
      { scopes: ["nomly:read"] },
    );
    expect(preview.json).toEqual({ coveredItemIds: [brot.id] });
    expect(await itemFor(fx.brot)).toBeDefined();

    const apply = await callTool("shopping_stock_check", {
      entries: [{ itemId: brot.id, quantity: 100, unitId: fx.unitId }],
    });
    expect(apply.isError).toBeFalsy();
    expect(await itemFor(fx.brot)).toBeUndefined();
  });

  it("autocompletes and replaces an item's article", async () => {
    const hits = await callTool("shopping_autocomplete", { query: "MCP-Mil" }, { scopes: ["nomly:read"] });
    expect((hits.json as { hits: Array<{ id: number }> }).hits).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: fx.milch })]),
    );
    await callTool("shopping_item_add", { ingredientId: fx.milch, quantity: 1, unitId: fx.unitId });
    const milch = (await itemFor(fx.milch))!;
    const res = await callTool("shopping_item_replace", { id: milch.id, newIngredientId: fx.butter });
    expect(res.isError).toBeFalsy();
    expect(res.json).toMatchObject({ oldItemRemoved: true });
    expect(await itemFor(fx.milch)).toBeUndefined();
    expect(await itemFor(fx.butter)).toBeDefined();
  });

  it("manages staple groups and their items, adds and clears them on the list", async () => {
    const created = await callTool("staple_groups_manage", { action: "create", name: "MCP-Grundbedarf" });
    expect(created.isError).toBeFalsy();
    const groupId = (created.json as { id: number }).id;
    const other = (await callTool("staple_groups_manage", { action: "create", name: "MCP-Drogerie" }))
      .json as { id: number };

    expect((await callTool("staple_groups_manage", { action: "rename" })).isError).toBe(true);
    const renamed = await callTool("staple_groups_manage", { action: "rename", id: groupId, name: "MCP-Basis" });
    expect(renamed.isError).toBeFalsy();
    expect((await callTool("staple_groups_manage", { action: "update", id: groupId })).isError).toBe(true);
    const filtered = await callTool("staple_groups_manage", {
      action: "update",
      id: groupId,
      filterByCadence: true,
    });
    expect(filtered.isError).toBeFalsy();
    const fetched = await callTool("staple_groups_get", { id: groupId });
    expect(fetched.json).toMatchObject({ name: "MCP-Basis", filterByCadence: true });
    const reorder = await callTool("staple_groups_manage", { action: "reorder", order: [other.id, groupId] });
    expect(reorder.isError).toBeFalsy();

    const add = await callTool("staple_group_items", {
      action: "add",
      groupId,
      ingredientId: fx.kaese,
      quantity: 2,
      unitId: fx.unitId,
    });
    expect(add.isError).toBeFalsy();
    const groupItemId = (add.json as { id: number }).id;
    const incomplete = await callTool("staple_group_items", {
      action: "update",
      groupId,
      itemId: groupItemId,
      unitId: null,
    });
    expect(incomplete.isError).toBe(true);
    const upd = await callTool("staple_group_items", {
      action: "update",
      groupId,
      itemId: groupItemId,
      note: "am Stück",
    });
    expect(upd.isError).toBeFalsy();
    await callTool("staple_group_items", { action: "add", groupId, ingredientId: fx.milch });

    const list = await callTool("staple_groups_get", {}, { scopes: ["nomly:read"] });
    const groups = (list.json as { groups: Array<{ id: number; name: string; itemCount: number }> }).groups;
    expect(groups.map((g) => g.id)).toEqual([other.id, groupId]);
    const one = await callTool("staple_groups_get", { id: groupId }, { scopes: ["nomly:read"] });
    const detail = one.json as { name: string; items: Array<{ id: number; ingredientId: number; note: string | null }> };
    expect(detail.name).toBe("MCP-Basis");
    expect(detail.items).toHaveLength(2);
    const milchItemId = detail.items.find((i) => i.ingredientId === fx.milch)!.id;
    const removed = await callTool("staple_group_items", { action: "remove", groupId, itemId: milchItemId });
    expect(removed.isError).toBeFalsy();

    const preview = await callTool("shopping_add_preview", { source: "staples" });
    const pg = (preview.json as { groups: Array<{ stapleGroupId: number; items: Array<{ stapleGroupItemId: number }> }> }).groups;
    expect(pg.find((g) => g.stapleGroupId === groupId)?.items).toHaveLength(1);

    const added = await callTool("shopping_add_from", {
      source: "staples",
      staples: [{ stapleGroupId: groupId, items: [{ stapleGroupItemId: groupItemId }] }],
    });
    expect(added.isError).toBeFalsy();
    const kaese = (await itemFor(fx.kaese))!;
    expect(kaese.stapleSources[0].stapleGroupId).toBe(groupId);

    // Remove the staple contribution directly, then re-add and clear selectively.
    const rm = await callTool("shopping_item_amounts", {
      id: kaese.id,
      action: "remove_staple_source",
      sourceId: kaese.stapleSources[0].sourceId,
    });
    expect(rm.isError).toBeFalsy();
    await callTool("shopping_add_from", {
      source: "staples",
      staples: [{ stapleGroupId: groupId, items: [{ stapleGroupItemId: groupItemId }] }],
    });
    expect((await callTool("shopping_clear", { mode: "selective" })).isError).toBe(true);
    const cleared = await callTool("shopping_clear", { mode: "selective", stapleGroupIds: [groupId] });
    expect(cleared.isError).toBeFalsy();
    // The staple note copied onto the item keeps it on the list, without the contribution.
    expect((await itemFor(fx.kaese))?.stapleSources).toEqual([]);

    const del = await callTool("staple_groups_manage", { action: "delete", id: other.id });
    expect(del.isError).toBeFalsy();
  });

  it("removes a meal source, previews due-soon, and clears the whole list", async () => {
    await callTool("shopping_add_from", {
      source: "meals",
      meals: [{ mealPlanId: fx.mealPlanId, ingredients: [{ recipeIngredientId: fx.recipeIngredientId }] }],
    });
    const brot = (await itemFor(fx.brot))!;
    const rm = await callTool("shopping_item_amounts", {
      id: brot.id,
      action: "remove_source",
      sourceId: brot.sources[0].sourceId,
    });
    expect(rm.isError).toBeFalsy();

    const due = await callTool("shopping_add_preview", { source: "due-soon" });
    expect(due.json).toMatchObject({ items: [] });
    const addDue = await callTool("shopping_add_from", { source: "due-soon", ingredientIds: [fx.milch] });
    expect(addDue.isError).toBeFalsy();

    expect((await listItems()).length).toBeGreaterThan(0);
    const all = await callTool("shopping_clear", { mode: "all" });
    expect(all.isError).toBeFalsy();
    expect(await listItems()).toEqual([]);
  });
});
