import { describe, it, expect } from "vitest";

import { apiEndpoints } from "@/lib/mcp/route-inventory";

/**
 * "The MCP server can do everything the API can": every v1 endpoint is exposed
 * by some MCP tool (its `covers`), or listed below with the reason it is not.
 * A new route without a tool fails here.
 */

/** Endpoints deliberately not offered over MCP, with why. */
const NOT_OVER_MCP: Record<string, string> = {};

/**
 * Endpoints whose tools are still being built (Phase 4 of the MCP plan).
 * Shrinks to empty; an endpoint gaining a tool must leave this list.
 */
const PENDING: readonly string[] = [
  "DELETE /api-tokens/[id]",
  "DELETE /categories/manage/[id]",
  "DELETE /ical-feeds/[id]",
  "DELETE /ingredients/bulk-conversions",
  "DELETE /ingredients/manage/[id]",
  "DELETE /meal-plans/[id]",
  "DELETE /quantifiers/manage/[id]",
  "DELETE /recipes/[id]",
  "DELETE /recipes/import-failures",
  "DELETE /recipes/import-failures/[id]",
  "DELETE /recipes/reparse-mutes",
  "DELETE /recipes/reparse-mutes/[id]",
  "DELETE /shopping",
  "DELETE /shopping/items/[id]/amount",
  "DELETE /shopping/items/[id]/manual/[amountId]",
  "DELETE /shopping/items/[id]/skip",
  "DELETE /shopping/items/[id]/source/[sourceId]",
  "DELETE /shopping/items/[id]/staple-source/[sourceId]",
  "DELETE /shopping/items/[id]/stock",
  "DELETE /shopping/unavailable",
  "DELETE /staple-groups/[id]",
  "DELETE /staple-groups/[id]/items/[itemId]",
  "DELETE /supermarkets/manage/[id]",
  "DELETE /tags/manage/[id]",
  "DELETE /units/manage/[id]",
  "DELETE /users/[id]",
  "GET /api-tokens",
  "GET /calendar-events",
  "GET /categories",
  "GET /categories/impact",
  "GET /categories/manage",
  "GET /categories/manage/[id]",
  "GET /ical-feeds",
  "GET /ical-feeds/[id]",
  "GET /ingredients",
  "GET /ingredients/alias-collisions",
  "GET /ingredients/impact",
  "GET /ingredients/manage",
  "GET /ingredients/manage/[id]",
  "GET /ingredients/merge-proposals",
  "GET /ingredients/similar",
  "GET /ingredients/usage",
  "GET /meal-plans",
  "GET /meal-plans/[id]/shopping-impact",
  "GET /meal-plans/[id]/upcoming-ingredient-uses",
  "GET /photos/[filename]",
  "GET /quantifiers",
  "GET /quantifiers/impact",
  "GET /quantifiers/manage",
  "GET /quantifiers/manage/[id]",
  "GET /recipes/import-failures",
  "GET /recipes/import-failures/[id]",
  "GET /recipes/reparse-mutes",
  "GET /reminders",
  "GET /settings/planner",
  "GET /shopping/autocomplete",
  "GET /shopping/preview-due-soon",
  "GET /shopping/preview-staples",
  "GET /shopping/store-availability",
  "GET /shopping/summary",
  "GET /shopping/today-meal-status",
  "GET /staple-groups",
  "GET /staple-groups/[id]",
  "GET /supermarkets/impact",
  "GET /supermarkets/manage",
  "GET /supermarkets/manage/[id]",
  "GET /supermarkets/manage/[id]/walk-order",
  "GET /tags",
  "GET /tags/impact",
  "GET /tags/manage",
  "GET /tags/manage/[id]",
  "GET /units",
  "GET /units/impact",
  "GET /units/manage",
  "GET /units/manage/[id]",
  "GET /users",
  "PATCH /categories/manage/[id]",
  "PATCH /ical-feeds/[id]",
  "PATCH /ingredients/manage/[id]",
  "PATCH /meal-plans/[id]",
  "PATCH /quantifiers/manage/[id]",
  "PATCH /recipes/[id]",
  "PATCH /recipes/[id]/favorite",
  "PATCH /recipes/[id]/needs-update",
  "PATCH /settings/planner",
  "PATCH /shopping/items/[id]/amount",
  "PATCH /shopping/items/[id]/manual/[amountId]",
  "PATCH /shopping/items/[id]/source/[sourceId]",
  "PATCH /staple-groups/[id]",
  "PATCH /staple-groups/[id]/items/[itemId]",
  "PATCH /supermarkets/manage/[id]",
  "PATCH /tags/manage/[id]",
  "PATCH /units/manage/[id]",
  "POST /api-tokens",
  "POST /categories",
  "POST /categories/bulk",
  "POST /categories/manage",
  "POST /categories/merge",
  "POST /ical-feeds",
  "POST /ical-feeds/[id]/refresh",
  "POST /ingredients",
  "POST /ingredients/bulk",
  "POST /ingredients/bulk-conversions",
  "POST /ingredients/check",
  "POST /ingredients/manage",
  "POST /ingredients/match",
  "POST /ingredients/merge",
  "POST /ingredients/parse",
  "POST /ingredients/reparse",
  "POST /meal-plans",
  "POST /meal-plans/[id]/duplicate-next",
  "POST /meal-plans/[id]/move",
  "POST /meal-plans/[id]/reorder",
  "POST /meal-plans/[id]/with-shopping",
  "POST /meal-plans/reorder-day",
  "POST /photos",
  "POST /quantifiers/manage",
  "POST /recipes",
  "POST /recipes/import-url",
  "POST /recipes/reparse-apply",
  "POST /recipes/reparse-mutes",
  "POST /recipes/reparse-scan",
  "POST /shopping/add-due-soon",
  "POST /shopping/add-meals",
  "POST /shopping/add-staples",
  "POST /shopping/clear",
  "POST /shopping/items/[id]/amount",
  "POST /shopping/items/[id]/replace",
  "POST /shopping/items/[id]/skip",
  "POST /shopping/preview-meals",
  "POST /shopping/stock",
  "POST /shopping/stock/preview",
  "POST /shopping/unavailable",
  "POST /staple-groups",
  "POST /staple-groups/[id]/items",
  "POST /supermarkets/bulk",
  "POST /supermarkets/manage",
  "POST /supermarkets/merge",
  "POST /tags/manage",
  "POST /tags/merge",
  "POST /units/manage",
  "POST /units/merge",
  "PUT /shopping/items/[id]/stock",
];

describe("MCP covers the API", { timeout: 120_000 }, () => {
  it("offers every endpoint as a tool, excludes it with a reason, or tracks it as pending", async () => {
    const { ALL_TOOLS } = await import("@/lib/mcp/server");
    const covered = new Set(ALL_TOOLS.flatMap((t) => t.covers));
    const endpoints = apiEndpoints();

    const unknownCovers = [...covered].filter((c) => !endpoints.includes(c));
    expect(unknownCovers, "tools claim endpoints that do not exist").toEqual([]);

    const missing = endpoints.filter(
      (e) => !covered.has(e) && !(e in NOT_OVER_MCP) && !PENDING.includes(e),
    );
    expect(missing, "endpoints without an MCP tool").toEqual([]);

    const stalePending = PENDING.filter((e) => covered.has(e) || !endpoints.includes(e));
    expect(stalePending, "covered or removed — drop from PENDING").toEqual([]);
  });

  it("has unique tool names", async () => {
    const { ALL_TOOLS } = await import("@/lib/mcp/server");
    const names = ALL_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
