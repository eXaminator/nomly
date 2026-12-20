import { NextResponse } from "next/server";
import { getAuth, AUTHENTIK_PROVIDER_ID } from "@/lib/auth/server";
import { safeNextPath } from "@/lib/auth/next-path";

/**
 * Start the Authentik login: `/login?next=/plan` → Authentik → back to
 * `/api/auth/callback/authentik` → `next`. A plain GET so the proxy (and the
 * client's re-auth guard) can send a top-level navigation here.
 *
 * An MCP client's authorization request lands here too when nobody is signed
 * in: better-auth sends it with the signed authorization query (`sig=…`).
 * Passing that on as `oauth_query` makes better-auth resume the authorization
 * (consent, then back to the client) once Authentik has signed the user in.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNextPath(url.searchParams.get("next"));
  const oauthQuery = url.searchParams.has("sig") ? url.search.slice(1) : undefined;
  let started;
  try {
    started = await getAuth().api.signInSocial({
      body: {
        provider: AUTHENTIK_PROVIDER_ID,
        callbackURL: next,
        ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
      },
      headers: request.headers,
      returnHeaders: true,
    });
  } catch (err) {
    // Typically Authentik being unreachable (discovery failed). better-auth
    // retries discovery on the next attempt, so a reload is the fix.
    console.warn("[auth] could not start the Authentik login", err);
  }
  const { headers, response } = started ?? {};
  if (!headers || !response?.url) {
    return new NextResponse(
      "Anmeldung gerade nicht möglich: Authentik ist nicht erreichbar. Bitte später neu laden.",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }
  const res = NextResponse.redirect(response.url);
  // The OAuth state / PKCE cookies better-auth set for the callback.
  for (const cookie of headers.getSetCookie()) {
    res.headers.append("set-cookie", cookie);
  }
  return res;
}
