import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Who a request acts for when it did not arrive with a browser session — today
 * an MCP client holding an OAuth access token for a user.
 *
 * The MCP server runs the existing route handlers in-process for that user
 * (see docs/superpowers/plans/2026-12-19-better-auth-mcp-server.md, A7). Those
 * handlers ask `getCurrentUser()` who is acting; inside `runAsPrincipal` that
 * answer comes from here instead of the (absent) session cookie, so favorites,
 * purchases and the learned store order land with the right person.
 */
export type Principal = {
  /** better-auth user id (the access token's `sub`). */
  userId: string;
  /** Scopes granted to the token, e.g. `nomly:read`. */
  scopes: readonly string[];
  /** The OAuth client acting for the user. */
  clientId: string;
};

const storage = new AsyncLocalStorage<Principal>();

/** Run `fn` (and everything it awaits) as `principal`. */
export function runAsPrincipal<T>(principal: Principal, fn: () => T): T {
  return storage.run(principal, fn);
}

/** The principal of the surrounding `runAsPrincipal`, if any. */
export function currentPrincipal(): Principal | undefined {
  return storage.getStore();
}
