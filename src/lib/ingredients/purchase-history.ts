import { desc, eq, inArray } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  ingredient,
  ingredientPurchase,
  ingredientPurchaseSource,
  supermarket,
  user,
} from "../../db/schema.ts";
import {
  distinctPurchaseDays,
  getPurchaseStats,
  type IngredientPurchaseStats,
} from "./purchase-stats.ts";

const SECONDS_PER_DAY = 24 * 60 * 60;

/** Why a purchase was on the list (see `ingredient_purchase_source`). */
export type PurchaseSource =
  | {
      kind: "meal";
      mealPlanId: number | null;
      recipeId: number | null;
      recipeTitle: string | null;
      mealDate: string | null;
    }
  | { kind: "staple"; stapleGroupId: number | null; stapleGroupName: string | null }
  | { kind: "manual" };

export type PurchaseHistoryEntry = {
  id: number;
  /** Check-off moment (unix seconds). */
  purchasedAt: number;
  /**
   * Days since the previous purchase day — the gap the cadence averages.
   * Null for the first purchase and for a second check-off on the same day
   * (same-day purchases count once).
   */
  gapDays: number | null;
  supermarketName: string | null;
  userName: string | null;
  /** Empty when the source is unknown (purchases recorded before sources were). */
  sources: PurchaseSource[];
};

export type PurchaseHistory = {
  ingredient: { id: number; name: string };
  stats: IngredientPurchaseStats;
  /** Newest first. */
  purchases: PurchaseHistoryEntry[];
};

/**
 * Every recorded purchase of one article with where it was bought, who
 * checked it off and why it was on the list. Null for an unknown article.
 */
export function getPurchaseHistory(ingredientId: number): PurchaseHistory | null {
  const art = db
    .select({ id: ingredient.id, name: ingredient.name })
    .from(ingredient)
    .where(eq(ingredient.id, ingredientId))
    .get();
  if (!art) return null;

  const rows = db
    .select({
      id: ingredientPurchase.id,
      purchasedAt: ingredientPurchase.purchasedAt,
      supermarketName: supermarket.name,
      userName: user.name,
    })
    .from(ingredientPurchase)
    .leftJoin(supermarket, eq(supermarket.id, ingredientPurchase.supermarketId))
    .leftJoin(user, eq(user.id, ingredientPurchase.userId))
    .where(eq(ingredientPurchase.ingredientId, ingredientId))
    .orderBy(desc(ingredientPurchase.purchasedAt), desc(ingredientPurchase.id))
    .all();

  const sourcesByPurchase = new Map<number, PurchaseSource[]>();
  if (rows.length > 0) {
    const sourceRows = db
      .select()
      .from(ingredientPurchaseSource)
      .where(
        inArray(
          ingredientPurchaseSource.purchaseId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(ingredientPurchaseSource.id)
      .all();
    for (const s of sourceRows) {
      const list = sourcesByPurchase.get(s.purchaseId) ?? [];
      if (s.kind === "meal") {
        list.push({
          kind: "meal",
          mealPlanId: s.mealPlanId,
          recipeId: s.recipeId,
          recipeTitle: s.recipeTitle,
          mealDate: s.mealDate,
        });
      } else if (s.kind === "staple") {
        list.push({
          kind: "staple",
          stapleGroupId: s.stapleGroupId,
          stapleGroupName: s.stapleGroupName,
        });
      } else {
        list.push({ kind: "manual" });
      }
      sourcesByPurchase.set(s.purchaseId, list);
    }
  }

  // Gaps between purchase days, as the cadence statistics count them: only
  // the latest check-off of a day carries the gap to the previous day.
  const days = distinctPurchaseDays(rows.map((r) => r.purchasedAt));
  const gapByTimestamp = new Map<number, number>();
  for (let i = 1; i < days.length; i++) {
    gapByTimestamp.set(days[i], (days[i] - days[i - 1]) / SECONDS_PER_DAY);
  }
  const seen = new Set<number>();
  const purchases = rows.map((r) => {
    // Two check-offs at the very same second: only the first listed gets the gap.
    const gap = seen.has(r.purchasedAt) ? null : (gapByTimestamp.get(r.purchasedAt) ?? null);
    seen.add(r.purchasedAt);
    return {
      id: r.id,
      purchasedAt: r.purchasedAt,
      gapDays: gap,
      supermarketName: r.supermarketName,
      userName: r.userName,
      sources: sourcesByPurchase.get(r.id) ?? [],
    };
  });

  return { ingredient: art, stats: getPurchaseStats(ingredientId), purchases };
}
