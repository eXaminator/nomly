import { ALL_SCOPES } from "./_helpers/mcp";
import { describe, it, expect, vi } from "vitest";

/**
 * The tool registry through the real MCP SDK (protocol 2026-07-28, stateless
 * POST), minus the bearer-token check: every tool's input schema must survive
 * the SDK's JSON-Schema conversion, and a call must reach the route.
 */

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "nomly-test", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

async function rpc(scopes: readonly string[], method: string, params: Record<string, unknown> = {}) {
  const { createMcpHandler } = await import("@modelcontextprotocol/server");
  const { buildMcpServer } = await import("@/lib/mcp/server");
  const { runAsPrincipal } = await import("@/lib/auth/principal");
  const mcp = createMcpHandler(() => buildMcpServer(scopes), { legacy: "reject" });
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-method": method,
    "mcp-protocol-version": "2026-07-28",
  };
  if (typeof params.name === "string") headers["mcp-name"] = params.name;
  const res = await runAsPrincipal({ userId: "u-sdk", scopes, clientId: "c" }, () =>
    mcp.fetch(
      new Request("http://nomly.internal/api/mcp", {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
      }),
    ),
  );
  expect(res.status).toBe(200);
  return (await res.json()) as { result?: Record<string, unknown>; error?: unknown };
}

describe("MCP over the SDK", { timeout: 120_000 }, () => {
  it("lists exactly the tools the scopes allow, each with an object input schema", async () => {
    const { toolsForScopes } = await import("@/lib/mcp/server");
    for (const scopes of [["nomly:read"], ["nomly:read", "nomly:write"], [...ALL_SCOPES]]) {
      const body = await rpc(scopes, "tools/list");
      const tools = body.result?.tools as Array<{ name: string; inputSchema: { type: string } }>;
      expect(tools.map((t) => t.name).sort()).toEqual(
        toolsForScopes(scopes).map((t) => t.name).sort(),
      );
      for (const t of tools) expect(t.inputSchema.type, t.name).toBe("object");
    }
  });

  it("calls a tool through the SDK", async () => {
    const body = await rpc(["nomly:read"], "tools/call", { name: "shopping_list_get", arguments: {} });
    const result = body.result as { content: Array<{ type: string; text: string }>; isError?: boolean };
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.content[0].text)).toHaveProperty("items");
  });

  it("offers the domain guide as a prompt", async () => {
    const list = await rpc(["nomly:read"], "prompts/list");
    expect((list.result?.prompts as Array<{ name: string }>).map((p) => p.name)).toEqual(["nomly_guide"]);
    const got = await rpc(["nomly:read"], "prompts/get", { name: "nomly_guide" });
    const messages = got.result?.messages as Array<{ content: { text: string } }>;
    expect(messages[0].content.text).toMatch(/^# nomly — Leitfaden/);
  });

  it("logs each tool call without its arguments or result", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      await rpc(["nomly:read"], "tools/call", {
        name: "recipes_search",
        arguments: { query: "geheimes Rezept" },
      });
      const lines = info.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("\"mcp\""));
      expect(lines).toHaveLength(1);
      const entry = JSON.parse(lines[0]);
      expect(entry).toMatchObject({ mcp: "tool", tool: "recipes_search", userId: "u-sdk", clientId: "c", outcome: "ok", status: 200 });
      expect(typeof entry.ms).toBe("number");
      expect(lines[0]).not.toContain("geheimes");
    } finally {
      info.mockRestore();
    }
  });
});
