import { NextResponse } from "next/server";

import { listConnectedApps } from "@/lib/auth/connected-apps";
import { getCurrentUser } from "@/lib/users/current";

/** The apps (MCP clients) the signed-in user has allowed to act for them. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ items: listConnectedApps(me.id) });
}
