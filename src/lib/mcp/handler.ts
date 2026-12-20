import { createMcpHandler } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";

import { runAsPrincipal } from "@/lib/auth/principal";
import { getAuth, mcpResource } from "@/lib/auth/server";
import { buildMcpServer } from "./server";

type Handler = (request: Request) => Promise<Response>;
let handler: Handler | undefined;

/**
 * The /api/mcp endpoint: MCP 2026-07-28 (stateless, one HTTP POST per
 * request — no legacy sessions), behind better-auth's access-token check.
 *
 * `requireMcpAuth` verifies the bearer token (signature, issuer, audience =
 * this endpoint, expiry) and answers 401 with the protected-resource metadata
 * pointer otherwise. A verified request then runs as the token's user, so the
 * route handlers behind the tools act for them.
 */
export function mcpHandler(): Handler {
  if (handler) return handler;
  const resource = mcpResource();
  const mcp = createMcpHandler(
    ({ authInfo }) => buildMcpServer(authInfo?.scopes ?? []),
    { legacy: "reject" },
  );
  handler = requireMcpAuth(
    getAuth(),
    (request, claims) => {
      const scopes = typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [];
      const clientId = String(claims.azp ?? claims.client_id ?? "");
      const userId = typeof claims.sub === "string" ? claims.sub : "";
      return runAsPrincipal({ userId, scopes, clientId }, () =>
        mcp.fetch(request, {
          authInfo: {
            token: "",
            clientId,
            scopes,
            expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
            resource: new URL(resource),
          },
        }),
      );
    },
    { resource },
  );
  return handler;
}
