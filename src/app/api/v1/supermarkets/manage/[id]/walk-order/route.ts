import { NextResponse } from "next/server";

import { parseId } from "@/lib/stammdaten/shared/route-helpers";
import { loadWalkOrder } from "@/lib/shopping/learned-order-db";

/** The store's full current walking order, for the "Laufweg" editor. Saving
 *  a correction goes through the store's PATCH (`walkOrderIngredientIds`). */
export async function GET(
  _r: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(loadWalkOrder(id));
}
