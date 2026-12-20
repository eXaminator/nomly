/**
 * Test helper for MCP tools: a fresh migrated SQLite DB (and photo dir) per
 * test file, and `callTool`, which runs a tool the way /api/mcp does — offered
 * only if the scopes allow it, arguments validated by its input schema, run as
 * the given user — and returns the MCP tool result.
 *
 * Import this module FIRST in a test file: it points `DATABASE_URL` at the
 * temp DB before anything imports `@/db`.
 */
import { afterAll } from "vitest";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import type { ToolResult } from "@/lib/mcp/result";

const tempDir = mkdtempSync(join(tmpdir(), "nomly-mcp-"));
process.env.DATABASE_URL = join(tempDir, "test.db");
process.env.PHOTO_DIR = join(tempDir, "photos");
mkdirSync(process.env.PHOTO_DIR);
{
  const sqlite = new Database(process.env.DATABASE_URL);
  migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" });
  sqlite.close();
}
afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

export const TEST_USER_ID = "u-mcp-test";
export const ALL_SCOPES = ["nomly:read", "nomly:write", "nomly:admin"] as const;

let userSeeded = false;
async function ensureTestUser() {
  if (userSeeded) return;
  const { db } = await import("@/db");
  const { user } = await import("@/db/schema");
  db.insert(user)
    .values({ id: TEST_USER_ID, name: "MCP Test", email: "mcp-test@nomly.test" })
    .onConflictDoNothing()
    .run();
  userSeeded = true;
}

export type CallToolResult = ToolResult & {
  /** The text content parsed as JSON (null for non-JSON or image results). */
  json: unknown;
  /** The first text content, if any. */
  text: string | undefined;
};

/**
 * Call an MCP tool by name. Throws if the tool is not offered for `scopes`
 * (that is what a client sees: the tool does not exist for it). Invalid
 * arguments come back as an error result, like the SDK answers them.
 */
export async function callTool(
  name: string,
  args: Record<string, unknown> = {},
  opts: { scopes?: readonly string[]; userId?: string } = {},
): Promise<CallToolResult> {
  await ensureTestUser();
  const { toolsForScopes } = await import("@/lib/mcp/server");
  const { toToolResult } = await import("@/lib/mcp/result");
  const { runAsPrincipal } = await import("@/lib/auth/principal");
  const scopes = opts.scopes ?? ALL_SCOPES;
  const tool = toolsForScopes(scopes).find((t) => t.name === name);
  if (!tool) throw new Error(`tool ${name} not offered for scopes ${scopes.join(" ")}`);

  const parsed = tool.inputSchema.safeParse(args);
  const result: ToolResult = parsed.success
    ? await runAsPrincipal(
        { userId: opts.userId ?? TEST_USER_ID, scopes, clientId: "test-client" },
        async () => toToolResult(await tool.run(parsed.data as never)),
      )
    : { isError: true, content: [{ type: "text", text: `invalid arguments: ${parsed.error.message}` }] };

  const first = result.content[0];
  const text = first?.type === "text" ? first.text : undefined;
  let json: unknown = null;
  if (text !== undefined && !result.isError) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { ...result, json, text };
}

/** Whether a tool is offered at all for these scopes. */
export async function isOffered(name: string, scopes: readonly string[]): Promise<boolean> {
  const { toolsForScopes } = await import("@/lib/mcp/server");
  return toolsForScopes(scopes).some((t) => t.name === name);
}
