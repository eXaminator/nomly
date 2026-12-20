import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { safeNextPath } from "@/lib/auth/next-path";

/**
 * Legacy login URL from before better-auth. Clients still running an old
 * bundle (the service worker serves the cached dashboard and its JS first)
 * send expired sessions here; without this route they hit better-auth's
 * catch-all and get a 404 instead of the login.
 *
 * The target is built from BASE_URL, not `request.url`: behind the reverse
 * proxy a route handler sees the container's bind address (0.0.0.0:3000).
 */
export function GET(request: Request) {
  const next = safeNextPath(new URL(request.url).searchParams.get("next"));
  const login = new URL("/login", env.BASE_URL);
  login.searchParams.set("next", next);
  return NextResponse.redirect(login, 307);
}
