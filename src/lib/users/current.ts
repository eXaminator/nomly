import { eq } from "drizzle-orm";
import { headers } from "next/headers";

import { db } from "@/db";
import { user } from "@/db/schema";
import { getAuth } from "@/lib/auth/server";
import { currentPrincipal } from "@/lib/auth/principal";

/** The signed-in user, as far as request handlers need to know them. */
export type CurrentUser = { id: string; name: string; email: string };

/**
 * The user the current request acts for, or null when there is none
 * (API-token and embed requests carry no user).
 *
 * Inside `runAsPrincipal` (the MCP server) that is the token's user; otherwise
 * the user behind the browser session.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const principal = currentPrincipal();
  if (principal) {
    return (
      db
        .select({ id: user.id, name: user.name, email: user.email })
        .from(user)
        .where(eq(user.id, principal.userId))
        .get() ?? null
    );
  }
  // Read the request headers before touching the auth config: during a static
  // prerender (`next build`, no env) this is what marks the page dynamic
  // instead of failing on the missing environment.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}
