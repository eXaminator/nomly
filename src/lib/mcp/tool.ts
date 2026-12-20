import type { z } from "zod";

import type { McpScope } from "@/lib/auth/server";
import type { RouteResult } from "./call-route";

/**
 * One MCP tool. A thin adapter: it turns its arguments into a call of an
 * existing route handler (`callRoute`) and the route's answer into the tool
 * result. All behavior lives in the routes and `src/lib`.
 */
export type NomlyTool<S extends z.ZodObject = z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  /** The scope a token needs for this tool to be offered at all. */
  scope: McpScope;
  inputSchema: S;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  /**
   * The API endpoints (`METHOD /path` under /api/v1, params as `[id]`) this
   * tool exposes — checked against the route tree so every endpoint stays
   * reachable over MCP.
   */
  covers: readonly string[];
  run: (args: z.infer<S>) => Promise<RouteResult>;
};

/** Identity helper that keeps each tool's argument type tied to its schema. */
export function defineTool<S extends z.ZodObject>(tool: NomlyTool<S>): NomlyTool<S> {
  return tool;
}
