import { getAuth } from "@/lib/auth/server";

/**
 * OAuth discovery for MCP clients — the protected-resource metadata of
 * /api/mcp and the authorization-server metadata — served by better-auth.
 */
export const GET = (request: Request) => getAuth().handler(request);
