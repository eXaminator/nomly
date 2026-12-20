import { NextResponse } from "next/server";
import { safeNextPath } from "@/lib/auth/next-path";

/**
 * Legacy login URL from before better-auth. Clients still running an old
 * bundle (the service worker serves the cached dashboard and its JS first)
 * send expired sessions here; without this route they hit better-auth's
 * catch-all and get a 404 instead of the login.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNextPath(url.searchParams.get("next"));
  const login = new URL("/login", request.url);
  login.searchParams.set("next", next);
  return NextResponse.redirect(login, 307);
}
