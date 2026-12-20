import { headers } from "next/headers";

import { getAuth } from "@/lib/auth/server";

/** The signed-in user, as far as request handlers need to know them. */
export type CurrentUser = { id: string; name: string; email: string };

/**
 * The user behind the current request's session, or null when there is none
 * (API-token and embed requests carry no user).
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  // Read the request headers before touching the auth config: during a static
  // prerender (`next build`, no env) this is what marks the page dynamic
  // instead of failing on the missing environment.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}
