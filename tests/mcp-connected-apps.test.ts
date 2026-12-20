import { TEST_USER_ID } from "./_helpers/mcp";
import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * Connected apps: what an MCP client holds after the user allowed it, how the
 * settings disconnect it, and that /api/mcp honours a disconnect at once even
 * though the client's JWT access token is still valid.
 */

const CLAUDE = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const OTHER = "https://other.example/client.json";

async function seed() {
  const { db } = await import("@/db");
  const s = await import("@/db/schema");
  const now = new Date();
  const later = new Date(Date.now() + 3600_000);
  db.insert(s.user).values([
    { id: TEST_USER_ID, name: "MCP Test", email: "mcp-test@nomly.test" },
    { id: "u-other", name: "Other", email: "other@nomly.test" },
  ]).onConflictDoNothing().run();
  db.insert(s.oauthClient).values([
    { id: "c1", clientId: CLAUDE, name: "Claude", uri: "https://claude.ai", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] },
    { id: "c2", clientId: OTHER, name: null, redirectUris: ["http://127.0.0.1/cb"] },
  ]).run();
  db.insert(s.oauthConsent).values([
    { id: "consent-me-claude", clientId: CLAUDE, userId: TEST_USER_ID, scopes: ["openid", "nomly:read", "nomly:write"], createdAt: now, updatedAt: now },
    { id: "consent-me-other", clientId: OTHER, userId: TEST_USER_ID, scopes: ["nomly:read"], createdAt: now, updatedAt: now },
    { id: "consent-other-claude", clientId: CLAUDE, userId: "u-other", scopes: ["nomly:read"], createdAt: now, updatedAt: now },
  ]).run();
  for (const [id, clientId, userId] of [
    ["r1", CLAUDE, TEST_USER_ID],
    ["r2", OTHER, TEST_USER_ID],
    ["r3", CLAUDE, "u-other"],
  ] as const) {
    db.insert(s.oauthRefreshToken).values({ id, token: `rt-${id}`, clientId, userId, expiresAt: later, createdAt: now, scopes: ["nomly:read"] }).run();
    db.insert(s.oauthAccessToken).values({ id: `a-${id}`, token: `at-${id}`, clientId, userId, expiresAt: later, createdAt: now, scopes: ["nomly:read"] }).run();
  }
}

afterEach(() => vi.restoreAllMocks());

describe("connected apps", { timeout: 120_000 }, () => {
  it("lists a user's apps and disconnects one with its tokens, leaving everything else", async () => {
    await seed();
    const { listConnectedApps, disconnectApp, hasActiveGrant } = await import("@/lib/auth/connected-apps");
    const { db } = await import("@/db");
    const s = await import("@/db/schema");

    const apps = listConnectedApps(TEST_USER_ID);
    expect(apps.map((a) => [a.id, a.name])).toEqual(
      expect.arrayContaining([["consent-me-claude", "Claude"], ["consent-me-other", OTHER]]),
    );
    expect(apps.find((a) => a.id === "consent-me-claude")?.scopes).toEqual(["openid", "nomly:read", "nomly:write"]);

    // Someone else's connection cannot be disconnected by consent id.
    expect(disconnectApp(TEST_USER_ID, "consent-other-claude")).toBe(false);
    expect(disconnectApp(TEST_USER_ID, "consent-me-claude")).toBe(true);
    expect(disconnectApp(TEST_USER_ID, "consent-me-claude")).toBe(false);

    expect(hasActiveGrant(TEST_USER_ID, CLAUDE)).toBe(false);
    expect(hasActiveGrant(TEST_USER_ID, OTHER)).toBe(true);
    expect(hasActiveGrant("u-other", CLAUDE)).toBe(true);
    const refresh = db.select({ id: s.oauthRefreshToken.id }).from(s.oauthRefreshToken).all().map((r) => r.id);
    const access = db.select({ id: s.oauthAccessToken.id }).from(s.oauthAccessToken).all().map((r) => r.id);
    expect(refresh.sort()).toEqual(["r2", "r3"]);
    expect(access.sort()).toEqual(["a-r2", "a-r3"]);
  });

  it("serves the settings routes for the signed-in user only", async () => {
    const { runAsPrincipal } = await import("@/lib/auth/principal");
    const { GET } = await import("@/app/api/v1/connected-apps/route");
    const { DELETE } = await import("@/app/api/v1/connected-apps/[id]/route");
    const asMe = <T,>(fn: () => T) => runAsPrincipal({ userId: TEST_USER_ID, scopes: [], clientId: "settings" }, fn);

    const list = await asMe(() => GET());
    expect(list.status).toBe(200);
    expect(((await list.json()) as { items: Array<{ id: string }> }).items.map((a) => a.id)).toEqual(["consent-me-other"]);

    const req = new Request("http://test/api/v1/connected-apps/x", { method: "DELETE" });
    const foreign = await asMe(() => DELETE(req, { params: Promise.resolve({ id: "consent-other-claude" }) }));
    expect(foreign.status).toBe(404);
    const mine = await asMe(() => DELETE(req, { params: Promise.resolve({ id: "consent-me-other" }) }));
    expect(mine.status).toBe(200);
  });

  it("turns away a valid token once its app is disconnected", async () => {
    const { serveVerified } = await import("@/lib/mcp/handler");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const served: string[] = [];
    const deps = {
      resource: "https://nomly.test/api/mcp",
      mcp: {
        fetch: async (_req: Request, opts: { authInfo: { clientId: string } }) => {
          served.push(opts.authInfo.clientId);
          return new Response("ok");
        },
      },
    };
    const req = () => new Request("https://nomly.test/api/mcp", { method: "POST" });

    // u-other still allows Claude.
    const ok = await serveVerified(req(), { sub: "u-other", azp: CLAUDE, scope: "nomly:read" }, deps);
    expect(ok.status).toBe(200);
    expect(served).toEqual([CLAUDE]);

    // The test user disconnected Claude above.
    const gone = await serveVerified(req(), { sub: TEST_USER_ID, azp: CLAUDE, scope: "nomly:read" }, deps);
    expect(gone.status).toBe(401);
    expect(gone.headers.get("www-authenticate")).toBe(
      'Bearer error="invalid_token", error_description="access to nomly was revoked", resource_metadata="https://nomly.test/.well-known/oauth-protected-resource/api/mcp"',
    );
    expect(served).toEqual([CLAUDE]);
    expect(JSON.parse(warn.mock.calls[0][0] as string)).toEqual({
      mcp: "rejected",
      userId: TEST_USER_ID,
      clientId: CLAUDE,
      reason: "no active grant",
    });

    // A removed user's grants go with them (FK cascade).
    const { db } = await import("@/db");
    const s = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    db.delete(s.user).where(eq(s.user.id, "u-other")).run();
    const removed = await serveVerified(req(), { sub: "u-other", azp: CLAUDE, scope: "nomly:read" }, deps);
    expect(removed.status).toBe(401);
  });
});
