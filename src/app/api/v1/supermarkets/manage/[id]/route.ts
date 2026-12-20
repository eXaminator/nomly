import { NextResponse } from "next/server";
import { z } from "zod";

import {
  errorToResponse,
  parseId,
} from "@/lib/stammdaten/shared/route-helpers";
import {
  deleteSupermarket,
  getSupermarketDetail,
  updateSupermarket,
} from "@/lib/stammdaten/supermarket/service";
import { saveWalkCorrection } from "@/lib/shopping/learned-order-db";
import { publishShoppingChanged } from "@/lib/shopping/realtime";
import { getCurrentUser } from "@/lib/users/current";

const updateSchema = z.object({
  name: z.string().min(1),
  orderedCategoryIds: z.array(z.number().int().positive()).default([]),
  unavailableIngredientIds: z.array(z.number().int().positive()).default([]),
  logoPath: z.string().nullable().optional(),
  subtitle: z.string().nullable().optional(),
  bgColor: z.string().nullable().optional(),
  textColor: z.string().nullable().optional(),
  logoScale: z.number().int().nullable().optional(),
  /** A hand-corrected walking order (articles first → last), sent only when
   *  the "Laufweg" tab was edited, with the articles the user moved. Saved as
   *  a new correction that places only the moved ones. */
  walkOrderIngredientIds: z.array(z.number().int().positive()).optional(),
  walkOrderMovedIds: z.array(z.number().int().positive()).default([]),
});

export async function GET(
  _r: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ error: "not found" }, { status: 404 });
  const detail = getSupermarketDetail(id);
  if (!detail) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(detail);
}

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = await request.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "validation" }, { status: 400 });
  try {
    const { walkOrderIngredientIds, walkOrderMovedIds, ...input } = parsed.data;
    const result = updateSupermarket(id, input);
    if (walkOrderIngredientIds) {
      const userId = (await getCurrentUser())?.id ?? null;
      saveWalkCorrection(id, walkOrderIngredientIds, walkOrderMovedIds, userId);
    }
    publishShoppingChanged();
    return NextResponse.json(result);
  } catch (e) {
    return errorToResponse(e);
  }
}

export async function DELETE(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ error: "not found" }, { status: 404 });
  const replaceParam = new URL(request.url).searchParams.get("replaceWith");
  const replaceWith = replaceParam ? Number(replaceParam) : undefined;
  if (replaceParam && (!Number.isInteger(replaceWith) || (replaceWith ?? 0) <= 0)) {
    return NextResponse.json({ error: "validation" }, { status: 400 });
  }
  try {
    const result = deleteSupermarket(id, replaceWith);
    publishShoppingChanged();
    return NextResponse.json(result);
  } catch (e) {
    return errorToResponse(e);
  }
}
