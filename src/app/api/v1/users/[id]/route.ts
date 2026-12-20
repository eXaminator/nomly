import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/users/current";
import { removeUser } from "@/lib/users/service";

/** Remove a user; their sessions and favorites cascade away. They reappear
 *  (without favorites) on their next login. */
export async function DELETE(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!removeUser(id)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
