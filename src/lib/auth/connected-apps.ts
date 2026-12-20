import { and, desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "@/db/schema";

/**
 * Apps (MCP clients such as Claude) a user has allowed to act for them over
 * OAuth. The grant is the `oauth_consent` row better-auth writes when the user
 * clicks "Erlauben" on /consent; the app then holds refresh tokens and
 * short-lived JWT access tokens.
 */
export type ConnectedApp = {
  /** The consent id — what the settings page revokes by. */
  id: string;
  clientId: string;
  name: string;
  /** The app's homepage, from its client metadata. */
  uri: string | null;
  icon: string | null;
  scopes: string[];
  connectedAt: number;
  updatedAt: number;
};

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((s): s is string => typeof s === "string");
  if (typeof value === "string") {
    try {
      return asStringArray(JSON.parse(value));
    } catch {
      return value.split(" ").filter(Boolean);
    }
  }
  return [];
}

/** The apps this user has connected, most recently (re)authorized first. */
export function listConnectedApps(userId: string): ConnectedApp[] {
  return db
    .select({
      id: oauthConsent.id,
      clientId: oauthConsent.clientId,
      name: oauthClient.name,
      uri: oauthClient.uri,
      icon: oauthClient.icon,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      updatedAt: oauthConsent.updatedAt,
    })
    .from(oauthConsent)
    .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.updatedAt))
    .all()
    .map((row) => ({
      id: row.id,
      clientId: row.clientId,
      name: row.name || row.clientId,
      uri: row.uri,
      icon: row.icon,
      scopes: asStringArray(row.scopes),
      connectedAt: row.createdAt.getTime(),
      updatedAt: row.updatedAt.getTime(),
    }));
}

/**
 * Disconnect one app: drop the user's consent for it and every refresh and
 * stored access token it holds for them, so it can neither refresh nor — via
 * {@link hasActiveGrant} on /api/mcp — keep using an access token it already
 * has. Returns false if there is no such connection for this user.
 */
export function disconnectApp(userId: string, consentId: string): boolean {
  return db.transaction((tx) => {
    const consent = tx
      .select({ clientId: oauthConsent.clientId })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.id, consentId), eq(oauthConsent.userId, userId)))
      .get();
    if (!consent) return false;
    const forClient = (table: typeof oauthAccessToken | typeof oauthRefreshToken) =>
      and(eq(table.userId, userId), eq(table.clientId, consent.clientId));
    tx.delete(oauthAccessToken).where(forClient(oauthAccessToken)).run();
    tx.delete(oauthRefreshToken).where(forClient(oauthRefreshToken)).run();
    tx.delete(oauthConsent)
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, consent.clientId)))
      .run();
    return true;
  });
}

/**
 * Whether the user still allows this app. Access tokens are self-contained
 * JWTs that stay valid for their lifetime (1 h); checking the grant on every
 * MCP request makes a disconnect in the settings take effect at once.
 */
export function hasActiveGrant(userId: string, clientId: string): boolean {
  return (
    db
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
      .limit(1)
      .get() != null
  );
}
