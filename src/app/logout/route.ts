import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth/server";
import { env } from "@/lib/env";

/**
 * End the nomly session, then hand over to Authentik's end-session endpoint
 * (when configured) so the IdP session ends too.
 */
async function logout(request: Request): Promise<NextResponse> {
  const target = env.OIDC_END_SESSION_URL ?? new URL("/", env.BASE_URL).toString();
  const res = NextResponse.redirect(target);
  try {
    const { headers } = await getAuth().api.signOut({
      headers: request.headers,
      returnHeaders: true,
    });
    for (const cookie of headers.getSetCookie()) {
      res.headers.append("set-cookie", cookie);
    }
  } catch {
    // No (valid) session — nothing to end; still leave via the IdP.
  }
  return res;
}

export const GET = logout;
export const POST = logout;
