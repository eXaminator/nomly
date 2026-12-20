import { describe, it, expect } from "vitest";

import { toToolResult } from "@/lib/mcp/result";
import { callRoute } from "@/lib/mcp/call-route";

describe("MCP tool plumbing", { timeout: 120_000 }, () => {
  it("offers tools by scope", async () => {
    const { toolsForScopes } = await import("@/lib/mcp/server");
    const names = (s: string[]) => toolsForScopes(s).map((t) => t.name);
    expect(names([])).toEqual([]);
    expect(names(["nomly:read"])).toContain("shopping_list_get");
    expect(names(["nomly:read"])).not.toContain("shopping_item_add");
    expect(names(["nomly:read", "nomly:write"])).toContain("shopping_item_add");
  });

  it("calls a route handler in-process with params, query and body", async () => {
    const seen: Record<string, unknown> = {};
    const handler = async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
      seen.method = req.method;
      seen.q = new URL(req.url).searchParams.get("q");
      seen.empty = new URL(req.url).searchParams.has("skip");
      seen.body = await req.json();
      seen.id = (await ctx.params).id;
      return Response.json({ ok: true }, { status: 201 });
    };
    const res = await callRoute(handler, {
      method: "PATCH",
      path: "/api/v1/x/7",
      params: { id: "7" },
      query: { q: "suppe", skip: undefined },
      body: { a: 1 },
    });
    expect(seen).toEqual({ method: "PATCH", q: "suppe", empty: false, body: { a: 1 }, id: "7" });
    expect(res).toEqual({ status: 201, ok: true, data: { ok: true } });
  });

  it("turns route errors into tool errors the model can read", () => {
    expect(toToolResult({ status: 404, ok: false, data: { error: "item not found" } })).toEqual({
      isError: true,
      content: [{ type: "text", text: 'HTTP 404: {"error":"item not found"}' }],
    });
    expect(toToolResult({ status: 200, ok: true, data: { items: [] } })).toEqual({
      content: [{ type: "text", text: '{"items":[]}' }],
    });
  });
});
