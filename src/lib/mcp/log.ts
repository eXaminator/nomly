/**
 * One log line per MCP tool call — which tool, for whom, through which app,
 * how long, and how it ended. Never the arguments or the result: those carry
 * the household's data. JSON so `docker logs nomly | grep '"mcp"'` is easy to
 * filter and parse.
 */
export type McpCallLog = {
  tool: string;
  userId: string;
  clientId: string;
  ms: number;
  /** `ok`, `error` (the route answered 4xx/5xx) or `exception` (it threw). */
  outcome: "ok" | "error" | "exception";
  /** The route's HTTP status, when it answered. */
  status?: number;
};

export function logMcpCall(entry: McpCallLog): void {
  console.info(JSON.stringify({ mcp: "tool", ...entry }));
}

/** An MCP request turned away after its token verified (e.g. the app was disconnected). */
export function logMcpRejected(entry: { userId: string; clientId: string; reason: string }): void {
  console.warn(JSON.stringify({ mcp: "rejected", ...entry }));
}
