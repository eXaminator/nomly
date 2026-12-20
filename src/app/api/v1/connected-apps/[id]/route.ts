import { NextResponse } from "next/server";

import { disconnectApp } from "@/lib/auth/connected-apps";
import { getCurrentUser } from "@/lib/users/current";

/**
 * Disconnect one of the signed-in user's apps (by consent id): its grant and
 * tokens are gone, and /api/mcp turns away its remaining access token.
 */
export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!disconnectApp(me.id, id)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
