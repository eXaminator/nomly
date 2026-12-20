import { NextResponse } from "next/server";
import { getPurchaseHistory } from "@/lib/ingredients/purchase-history";

/**
 * GET /api/v1/ingredients/purchases?id=<ingredientId>
 * An article's buying history: every recorded purchase (newest first) with
 * the gap to the previous one, store, who checked it off and why it was on
 * the list, plus the cadence statistics (average and span of the gaps).
 */
export function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("id");
  const id = raw != null ? Number(raw) : NaN;
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "missing or invalid `id`" }, { status: 400 });
  }
  const history = getPurchaseHistory(id);
  if (!history) {
    return NextResponse.json({ error: "ingredient not found" }, { status: 404 });
  }
  return NextResponse.json(history);
}
