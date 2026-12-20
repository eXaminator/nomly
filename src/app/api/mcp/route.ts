import { mcpHandler } from "@/lib/mcp/handler";

/** The MCP server. POST only — the 2026-07-28 protocol needs no GET stream. */
export const POST = (request: Request) => mcpHandler()(request);
