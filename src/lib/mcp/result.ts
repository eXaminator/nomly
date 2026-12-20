import type { RouteResult } from "./call-route";

/** The subset of an MCP `CallToolResult` the tools produce. */
export type ToolResult = {
  content: Array<
    { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
  >;
  isError?: boolean;
};

/**
 * Turn a route's answer into a tool result: the JSON body as text, or — for a
 * 4xx/5xx — an error result carrying the status and the route's error body, so
 * the model sees what to fix (e.g. a validation error) instead of a protocol
 * failure.
 */
export function toToolResult(result: RouteResult): ToolResult {
  if (result.image) {
    return { content: [{ type: "image", ...result.image }] };
  }
  const text =
    typeof result.data === "string" ? result.data : JSON.stringify(result.data ?? null);
  if (!result.ok) {
    return { isError: true, content: [{ type: "text", text: `HTTP ${result.status}: ${text}` }] };
  }
  return { content: [{ type: "text", text }] };
}
