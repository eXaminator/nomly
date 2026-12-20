import { describe, it, expect } from "vitest";

import { apiEndpoints } from "@/lib/mcp/route-inventory";

/**
 * "The MCP server can do everything the API can": every v1 endpoint is exposed
 * by exactly one MCP tool (its `covers`), or listed below with the reason it is
 * not. A new route without a tool fails here.
 */

/** Endpoints deliberately not offered over MCP, with why. */
const NOT_OVER_MCP: Record<string, string> = {
  "GET /connected-apps":
    "the OAuth grants themselves: an app connected over MCP must not see or manage which apps hold access",
  "DELETE /connected-apps/[id]":
    "the OAuth grants themselves: disconnecting apps is for the user in the settings, not for an app",
};

/** Prefixes of tool names, to find tool references in descriptions. */
const TOOL_REF = /`((?:recipes?|photo|meal_plan|planner|reminders|calendar|ical|shopping|staple|masterdata|ingredient|admin)_[a-z_]+)`/g;

describe("MCP covers the API", { timeout: 120_000 }, () => {
  it("offers every endpoint as exactly one tool, or excludes it with a reason", async () => {
    const { ALL_TOOLS } = await import("@/lib/mcp/server");
    const covers = ALL_TOOLS.flatMap((t) => t.covers);
    const covered = new Set(covers);
    const endpoints = apiEndpoints();

    const unknownCovers = [...covered].filter((c) => !endpoints.includes(c));
    expect(unknownCovers, "tools claim endpoints that do not exist").toEqual([]);

    const twice = covers.filter((c, i) => covers.indexOf(c) !== i);
    expect(twice, "endpoints covered by more than one tool").toEqual([]);

    const missing = endpoints.filter((e) => !covered.has(e) && !(e in NOT_OVER_MCP));
    expect(missing, "endpoints without an MCP tool").toEqual([]);

    const staleExclusions = Object.keys(NOT_OVER_MCP).filter(
      (e) => covered.has(e) || !endpoints.includes(e),
    );
    expect(staleExclusions, "covered or removed — drop from NOT_OVER_MCP").toEqual([]);
  });

  it("has unique tool names", async () => {
    const { ALL_TOOLS } = await import("@/lib/mcp/server");
    const names = ALL_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("only refers to tools that exist", async () => {
    const { ALL_TOOLS, INSTRUCTIONS, GUIDE } = await import("@/lib/mcp/server");
    const names = new Set(ALL_TOOLS.map((t) => t.name));
    const texts = [
      ["INSTRUCTIONS", INSTRUCTIONS],
      ["GUIDE", GUIDE],
      ...ALL_TOOLS.map((t) => [t.name, `${t.description} ${JSON.stringify(t.inputSchema.toJSONSchema?.() ?? {})}`]),
    ];
    const dangling = texts.flatMap(([owner, text]) =>
      [...text.matchAll(TOOL_REF)].map((m) => m[1]).filter((n) => !names.has(n)).map((n) => `${owner} → ${n}`),
    );
    expect(dangling).toEqual([]);
  });
});
