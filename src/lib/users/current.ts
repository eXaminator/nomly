import { headers } from "next/headers";

import { getAuth } from "@/lib/auth/server";

/** The signed-in user, as far as request handlers need to know them. */
export type CurrentUser = { id: string; name: string; email: string };

/**
 * The user behind the current request's session, or null when there is none
 * (API-token and embed requests carry no user).
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}
