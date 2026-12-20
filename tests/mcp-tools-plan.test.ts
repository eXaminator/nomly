import { callTool, isOffered } from "./_helpers/mcp";
import { describe, it, expect, beforeAll } from "vitest";

/**
 * Plan-area MCP tools (meal plan, planner settings, reminders, calendar, iCal
 * feeds) called in-process against a temp DB. No network: the only feed URL
 * points at a closed local port, so a refresh fails fast.
 */

type Meal = { id: number; date: string; sortOrder: number; isLeftover: boolean; note: string | null };

let soupId: number;
let pastaId: number;

async function mealsOn(from: string, to = from): Promise<Meal[]> {
  const res = await callTool("meal_plan_list", { from, to }, { scopes: ["nomly:read"] });
  expect(res.isError, res.text).toBeFalsy();
  return (res.json as { mealPlans: Meal[] }).mealPlans;
}

async function addMeal(recipeId: number, date: string): Promise<number> {
  const res = await callTool("meal_plan_add", { recipeId, date });
  expect(res.isError, res.text).toBeFalsy();
  return (res.json as { id: number }).id;
}

describe("MCP plan tools", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const { db } = await import("@/db");
    const { recipe, recipeReminder } = await import("@/db/schema");
    soupId = db.insert(recipe).values({ title: "Linsensuppe", servings: 4 }).returning().get().id;
    pastaId = db.insert(recipe).values({ title: "Pasta", servings: 2 }).returning().get().id;
    db.insert(recipeReminder)
      .values({ recipeId: soupId, daysBefore: 1, hour: 18, text: "Linsen einweichen" })
      .run();
  });

  it("adds, lists, updates and deletes meals", async () => {
    const id = await addMeal(soupId, "2027-01-04");
    const [meal] = await mealsOn("2027-01-04");
    expect(meal).toMatchObject({ id, date: "2027-01-04", sortOrder: 0, isLeftover: false });

    const upd = await callTool("meal_plan_update", { id, note: "doppelt", servingsOverride: 6 });
    expect(upd.isError, upd.text).toBeFalsy();
    expect((await mealsOn("2027-01-04"))[0]).toMatchObject({ note: "doppelt", servings: 6 });

    const list = await callTool("meal_plan_list", { from: "2027-01-01", to: "2027-01-07" });
    expect((list.json as { reminders: Array<{ text: string; date: string }> }).reminders).toEqual([
      expect.objectContaining({ text: "Linsen einweichen", date: "2027-01-03" }),
    ]);

    const impact = await callTool("meal_plan_insights", { kind: "shopping_impact", id });
    expect(impact.json).toEqual({ itemCount: 0 });

    const del = await callTool("meal_plan_delete", { id, shopping: "subtract" });
    expect(del.json).toMatchObject({ ok: true, mode: "subtract" });
    expect(await mealsOn("2027-01-04")).toEqual([]);

    const plain = await addMeal(pastaId, "2027-01-04");
    expect((await callTool("meal_plan_delete", { id: plain })).json).toEqual({ ok: true });
    expect(await mealsOn("2027-01-04")).toEqual([]);
  });

  it("rejects an unknown recipe and an invalid date", async () => {
    const missing = await callTool("meal_plan_add", { recipeId: 999_999, date: "2027-01-04" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("HTTP 400");
    const badDate = await callTool("meal_plan_list", { from: "4.1.2027", to: "2027-01-10" });
    expect(badDate.isError).toBe(true);
    expect(badDate.text).toContain("invalid arguments");
  });

  it("arranges meals: move, reorder, reorder_day, duplicate_next", async () => {
    const a = await addMeal(soupId, "2027-02-01");
    const b = await addMeal(pastaId, "2027-02-01");

    await callTool("meal_plan_arrange", { action: "reorder_day", date: "2027-02-01", orderedIds: [b, a] });
    expect((await mealsOn("2027-02-01")).map((m) => m.id)).toEqual([b, a]);

    await callTool("meal_plan_arrange", { action: "reorder", id: a, direction: "up" });
    expect((await mealsOn("2027-02-01")).map((m) => m.id)).toEqual([a, b]);

    await callTool("meal_plan_arrange", { action: "move", id: b, date: "2027-02-03" });
    expect((await mealsOn("2027-02-03")).map((m) => m.id)).toEqual([b]);

    const dup = await callTool("meal_plan_arrange", { action: "duplicate_next", id: a });
    const dupId = (dup.json as { id: number }).id;
    expect((await mealsOn("2027-02-02"))[0]).toMatchObject({ id: dupId, isLeftover: true });

    const uses = await callTool("meal_plan_insights", { kind: "upcoming_ingredient_uses", id: a });
    expect(uses.json).toMatchObject({ mealDate: "2027-02-01", byIngredientId: {} });

    const incomplete = await callTool("meal_plan_arrange", { action: "move", id: a });
    expect(incomplete.isError).toBe(true);
    expect(incomplete.text).toContain("move needs date");
  });

  it("reads and updates planner settings", async () => {
    expect((await callTool("planner_settings_get", {}, { scopes: ["nomly:read"] })).json).toEqual({
      daysVisible: 7,
      startWeekday: 1,
    });
    const upd = await callTool("planner_settings_update", { startWeekday: 6 });
    expect(upd.json).toEqual({ daysVisible: 7, startWeekday: 6 });
    const bad = await callTool("planner_settings_update", { daysVisible: 40 });
    expect(bad.isError).toBe(true);
  });

  it("lists reminders, filtered by hour", async () => {
    await addMeal(soupId, "2027-03-10");
    const all = await callTool("reminders_list", { from: "2027-03-09", to: "2027-03-09" });
    expect((all.json as { reminders: unknown[] }).reminders).toHaveLength(1);
    const other = await callTool("reminders_list", { from: "2027-03-09", to: "2027-03-09", hour: 7 });
    expect((other.json as { reminders: unknown[] }).reminders).toHaveLength(0);
  });

  it("manages iCal feeds and lists calendar events", async () => {
    const created = await callTool("ical_feeds_manage", {
      action: "create",
      name: "Familie",
      url: "http://127.0.0.1:1/familie.ics",
    });
    expect(created.isError, created.text).toBeFalsy();
    const feed = created.json as { id: number; color: string; enabled: boolean };
    expect(feed).toMatchObject({ color: "#3b82f6", enabled: true });

    const updated = await callTool("ical_feeds_manage", { action: "update", id: feed.id, enabled: false });
    expect(updated.json).toMatchObject({ id: feed.id, enabled: false });

    const one = await callTool("ical_feeds_get", { id: feed.id }, { scopes: ["nomly:read"] });
    expect(one.json).toMatchObject({ name: "Familie", enabled: false });
    const list = await callTool("ical_feeds_get", {});
    expect((list.json as { feeds: unknown[] }).feeds).toHaveLength(1);

    const reorder = await callTool("ical_feeds_manage", { action: "reorder", orderedIds: [feed.id] });
    expect(reorder.json).toEqual({ ok: true });

    // Unreachable URL: the refresh fails fast and reports the error (502).
    const refresh = await callTool("ical_feeds_manage", { action: "refresh", id: feed.id });
    expect(refresh.isError).toBe(true);
    expect(refresh.text).toContain("HTTP 502");

    const events = await callTool("calendar_events", { from: "2027-01-01", to: "2027-01-07" });
    expect(events.json).toEqual({ events: expect.any(Object) });

    const noName = await callTool("ical_feeds_manage", { action: "create", url: "https://x.test/a.ics" });
    expect(noName.text).toContain("create needs name and url");

    expect((await callTool("ical_feeds_manage", { action: "delete", id: feed.id })).json).toEqual({ ok: true });
    const gone = await callTool("ical_feeds_get", { id: feed.id });
    expect(gone.text).toContain("HTTP 404");
  });

  it("offers write tools only with nomly:write", async () => {
    for (const name of [
      "meal_plan_add",
      "meal_plan_update",
      "meal_plan_delete",
      "meal_plan_arrange",
      "planner_settings_update",
      "ical_feeds_manage",
    ]) {
      expect(await isOffered(name, ["nomly:read"]), name).toBe(false);
      expect(await isOffered(name, ["nomly:read", "nomly:write"]), name).toBe(true);
    }
    for (const name of [
      "meal_plan_list",
      "meal_plan_insights",
      "planner_settings_get",
      "reminders_list",
      "calendar_events",
      "ical_feeds_get",
    ]) {
      expect(await isOffered(name, ["nomly:read"]), name).toBe(true);
    }
  });

  it("covers exactly existing API endpoints", async () => {
    const { apiEndpoints } = await import("@/lib/mcp/route-inventory");
    const { planTools } = await import("@/lib/mcp/tools/plan");
    const { icalTools } = await import("@/lib/mcp/tools/ical");
    const endpoints = new Set(apiEndpoints());
    const covered = [...planTools, ...icalTools].flatMap((t) => t.covers);
    for (const c of covered) expect(endpoints.has(c), c).toBe(true);
    const mine = [...endpoints].filter((e) =>
      /^\w+ \/(meal-plans|settings\/planner|calendar-events|reminders|ical-feeds)\b/.test(e),
    );
    expect([...covered].sort()).toEqual(mine.sort());
  });
});
