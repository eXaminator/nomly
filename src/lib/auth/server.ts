import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { genericOAuth, jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { db } from "../../db/index.ts";
import * as schema from "../../db/schema.ts";
import { env } from "../env.ts";

/**
 * The provider id of the Authentik login — part of the OAuth callback path
 * (`/api/auth/callback/authentik`, registered in Authentik) and the
 * `account.provider_id` of every user.
 */
export const AUTHENTIK_PROVIDER_ID = "authentik";

const DAY_SEC = 60 * 60 * 24;

/**
 * What an MCP client may do, granted per client on the consent page. Read and
 * write cover everyday use; admin is reserved for user and API-token
 * management.
 */
export const MCP_SCOPES = ["nomly:read", "nomly:write", "nomly:admin"] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

/**
 * Whether this server can offer MCP at all: OAuth for MCP requires an HTTPS
 * resource URL (plain HTTP only on localhost/loopback). A dev server reached
 * over plain HTTP under a real hostname (a directly exposed dev port) runs
 * without it — login and the app work, /api/mcp answers 503.
 */
export function mcpAvailable(): boolean {
  const url = new URL(env.BASE_URL);
  return (
    url.protocol === "https:" ||
    ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname) ||
    url.hostname.endsWith(".localhost")
  );
}

/** The MCP endpoint — also the OAuth resource (token audience) it accepts. */
export function mcpResource(): string {
  return new URL("/api/mcp", env.BASE_URL).toString();
}

/**
 * Authentication: better-auth, with Authentik as the only way in.
 *
 * No local passwords — `emailAndPassword` stays off, and the only provider is
 * Authentik via OIDC discovery.
 *
 * For MCP, better-auth is also an OAuth 2.1 authorization server (`mcp()`,
 * with `jwt()` signing the access tokens). MCP clients identify themselves by
 * a Client ID Metadata Document (`cimd()`); dynamic client registration stays
 * off. better-auth owns `user`, `session`, `account`
 * and `verification` (see `db/schema.ts`). Imported by the Next app and by
 * `server.mts` (WebSocket upgrades), so it sticks to relative `.ts` imports.
 *
 * Built on first use, not at import: the config reads the environment, and
 * `next build` (and every test that merely imports a route) has none.
 */
function baseOptions() {
  return {
    baseURL: env.BASE_URL,
    secret: env.SESSION_SECRET,
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    // jwt()'s session→JWT endpoint; nothing here hands out session JWTs.
    disabledPaths: ["/token"],
    session: {
      // A sliding 30-day window: a session expires after 30 days without use,
      // and any request at least a day after the last extension pushes the
      // expiry out again — the same inactivity timeout the app always had.
      expiresIn: 30 * DAY_SEC,
      updateAge: DAY_SEC,
    },
  };
}

function authentik() {
  return genericOAuth({
    config: [
      {
        providerId: AUTHENTIK_PROVIDER_ID,
        discoveryUrl: new URL(
          ".well-known/openid-configuration",
          env.OIDC_ISSUER.endsWith("/") ? env.OIDC_ISSUER : `${env.OIDC_ISSUER}/`,
        ).toString(),
        clientId: env.OIDC_CLIENT_ID,
        clientSecret: env.OIDC_CLIENT_SECRET,
        scopes: ["openid", "profile", "email", "offline_access"],
        pkce: true,
        // Authentik is the source of truth for name and email: refresh them
        // from the claims on every login.
        overrideUserInfo: true,
      },
    ],
  });
}

function createAuth() {
  return betterAuth({
    ...baseOptions(),
    plugins: [
      authentik(),
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: mcpResource(),
        scopes: ["openid", "profile", "email", "offline_access", ...MCP_SCOPES],
        // Short-lived access tokens (self-contained JWTs; /api/mcp also checks
        // the grant on every call), refresh tokens good for a month of
        // inactivity — the better-auth defaults, pinned here on purpose.
        accessTokenExpiresIn: 60 * 60,
        refreshTokenExpiresIn: 30 * 24 * 60 * 60,
      }),
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ],
  });
}

/** better-auth without the MCP authorization server (see {@link mcpAvailable}). */
function createAuthWithoutMcp() {
  return betterAuth({ ...baseOptions(), plugins: [authentik()] });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth["$Infer"]["Session"];

let instance: Auth | undefined;

export function getAuth(): Auth {
  // Without MCP the instance lacks the OAuth endpoints; nothing reaches them
  // then (/api/mcp checks mcpAvailable() first), so it is typed as the full one.
  instance ??= mcpAvailable() ? createAuth() : (createAuthWithoutMcp() as unknown as Auth);
  return instance;
}
