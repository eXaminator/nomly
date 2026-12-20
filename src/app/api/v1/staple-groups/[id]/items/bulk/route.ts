import { NextResponse } from "next/server";
import { z } from "zod";
import { addIngredientsToGroup, StapleGroupError } from "@/lib/staples/groups";

const schema = z.object({
  items: z
    .array(
      z.object({
        ingredientId: z.number().int().positive(),
        quantity: z.number().positive().nullable().optional(),
        unitId: z.number().int().positive().nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
});

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Add several articles to a group, each with its own amount (none given =
 *  1 of its default unit); articles already in the group are skipped. */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: rawId } = await ctx.params;
  const groupId = parseId(rawId);
  if (!groupId)
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "validation" }, { status: 400 });
  }
  try {
    const result = addIngredientsToGroup(groupId, parsed.data.items);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof StapleGroupError) {
      return NextResponse.json(
        { error: e.code, message: e.message },
        { status: e.status },
      );
    }
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
