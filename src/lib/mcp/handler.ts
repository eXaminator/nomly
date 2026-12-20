import { createMcpHandler } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";

import { hasActiveGrant } from "@/lib/auth/connected-apps";
import { runAsPrincipal } from "@/lib/auth/principal";
import { getAuth, mcpAvailable, mcpResource } from "@/lib/auth/server";
import { logMcpRejected } from "./log";
import { buildMcpServer } from "./server";

type Handler = (request: Request) => Promise<Response>;

type AuthInfo = {
  token: string;
  clientId: string;
  scopes: string[];
  expiresAt?: number;
  resource?: URL;
};

/**
 * 401 for a token that verified but whose grant is gone — the user
 * disconnected the app in the settings, or the user was removed. The
 * `resource_metadata` pointer sends the client back through authorization,
 * exactly like for an expired token.
 */
function revokedResponse(resource: string): Response {
  const url = new URL(resource);
  const metadata = new URL(`/.well-known/oauth-protected-resource${url.pathname}`, url.origin);
  return Response.json(
    { error: "invalid_token", error_description: "access to nomly was revoked" },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer error="invalid_token", error_description="access to nomly was revoked", resource_metadata="${metadata}"`,
      },
    },
  );
}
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
  if (!mcpAvailable()) {
    // A dev server on plain HTTP under a real hostname: OAuth for MCP needs HTTPS.
    handler = async () =>
      Response.json(
        { error: "MCP needs this server to run on HTTPS (or localhost); BASE_URL is plain HTTP." },
        { status: 503 },
      );
    return handler;
  }
  const resource = mcpResource();
  const mcp = createMcpHandler(
    ({ authInfo }) => buildMcpServer(authInfo?.scopes ?? []),
    { legacy: "reject" },
  );
  handler = requireMcpAuth(
    getAuth(),
    (request, claims) => serveVerified(request, claims, { resource, mcp }),
    { resource },
  );
  return handler;
}

/**
 * Serve an MCP request whose access token has verified: turn it away if the
 * user no longer allows the app (disconnected in the settings, or the user
 * was removed), otherwise run it as the token's user.
 */
export function serveVerified(
  request: Request,
  claims: Record<string, unknown>,
  deps: {
    resource: string;
    mcp: { fetch: (request: Request, opts: { authInfo: AuthInfo }) => Promise<Response> };
  },
): Promise<Response> {
  const scopes = typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [];
  const clientId = String(claims.azp ?? claims.client_id ?? "");
  const userId = typeof claims.sub === "string" ? claims.sub : "";
  if (!userId || !clientId || !hasActiveGrant(userId, clientId)) {
    logMcpRejected({ userId, clientId, reason: "no active grant" });
    return Promise.resolve(revokedResponse(deps.resource));
  }
  return runAsPrincipal({ userId, scopes, clientId }, () =>
    deps.mcp.fetch(request, {
      authInfo: {
        token: "",
        clientId,
        scopes,
        expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
        resource: new URL(deps.resource),
      },
    }),
  );
}
