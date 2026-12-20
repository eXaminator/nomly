import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  ingredientPurchase,
  ingredientPurchaseSource,
  shoppingItemAmount,
  shoppingItemSource,
  shoppingItemStapleSource,
} from "../../db/schema.ts";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Either the top-level `db` or a transaction handle — both expose the same
 *  query builder surface used here. */
type Db = typeof db | Tx;

/**
 * Record that the shopping item `itemId` (for `ingredientId`) was checked off
 * — i.e. bought — at `purchasedAt` (unix seconds). Idempotent per item: any
 * purchase previously recorded for this item is replaced, so a repeated
 * check (offline replay, double toggle) never double-counts.
 *
 * The `shopping_item_id` link is soft (see the table note in schema.ts): the
 * item may be swept/cleared later while this purchase row lives on as history.
 *
 * `supermarketId` is the store filter that was active at check-off (null when
 * none was); the per-store check-off sequence feeds the learned walking order.
 * The caller must pass an existing store id or null — the column is a real
 * foreign key. `userId` is who checked it off (null when unknown) — the
 * learned order trusts a sequence by one person more than pairs interleaved
 * from two people who split up; it must also be an existing user id or null.
 *
 * The item's contributions at this moment are stored with the purchase as its
 * source (see {@link recordPurchaseSources}).
 */
export function recordPurchaseForCheck(
  handle: Db,
  itemId: number,
  ingredientId: number,
  purchasedAt: number,
  supermarketId: number | null = null,
  userId: string | null = null,
): void {
  handle
    .delete(ingredientPurchase)
    .where(eq(ingredientPurchase.shoppingItemId, itemId))
    .run();
  const purchaseId = handle
    .insert(ingredientPurchase)
    .values({
      ingredientId,
      shoppingItemId: itemId,
      purchasedAt,
      supermarketId,
      userId,
    })
    .returning({ id: ingredientPurchase.id })
    .all()[0].id;
  recordPurchaseSources(handle, purchaseId, itemId);
}

/**
 * Snapshot why item `itemId` was on the list onto purchase `purchaseId`: one
 * `meal` row per planned-meal contribution, one `staple` row per staple-group
 * contribution, and one `manual` row when it has manual amounts — or when it
 * has no contribution at all (added by hand without an amount, or from the
 * due-soon suggestions). Migration 0062 backfills with the same rules.
 */
export function recordPurchaseSources(
  handle: Db,
  purchaseId: number,
  itemId: number,
): void {
  const meals = handle
    .select({
      mealPlanId: shoppingItemSource.mealPlanId,
      recipeId: shoppingItemSource.recipeId,
      recipeTitle: shoppingItemSource.recipeTitle,
      mealDate: shoppingItemSource.mealDate,
    })
    .from(shoppingItemSource)
    .where(eq(shoppingItemSource.itemId, itemId))
    .all();
  const staples = handle
    .select({
      stapleGroupId: shoppingItemStapleSource.stapleGroupId,
      stapleGroupName: shoppingItemStapleSource.stapleGroupName,
    })
    .from(shoppingItemStapleSource)
    .where(eq(shoppingItemStapleSource.itemId, itemId))
    .all();
  const hasManual =
    handle
      .select({ id: shoppingItemAmount.id })
      .from(shoppingItemAmount)
      .where(eq(shoppingItemAmount.itemId, itemId))
      .limit(1)
      .all().length > 0;

  const rows: Array<typeof ingredientPurchaseSource.$inferInsert> = [
    ...meals.map((m) => ({ purchaseId, kind: "meal" as const, ...m })),
    ...staples.map((g) => ({ purchaseId, kind: "staple" as const, ...g })),
  ];
  if (hasManual || rows.length === 0) {
    rows.push({ purchaseId, kind: "manual" });
  }
  handle.insert(ingredientPurchaseSource).values(rows).run();
}

/**
 * Retract the purchase a check created for `itemId`, if any. Used when an
 * item is un-checked — the check was a mistake, so the "bought" event is
 * undone. No-op when the item has no recorded purchase.
 */
export function retractPurchaseForItem(handle: Db, itemId: number): void {
  handle
    .delete(ingredientPurchase)
    .where(eq(ingredientPurchase.shoppingItemId, itemId))
    .run();
}

/**
 * Cut the link between `itemId` and the purchase its check created, keeping
 * the purchase as history. Used when a checked item is reactivated (re-added
 * within the 24 h grace window): the item was bought and is simply needed
 * again — the earlier purchase stays (buying cadence, the store's learned
 * walking order) and the next check records a purchase of its own.
 */
export function detachPurchaseFromItem(handle: Db, itemId: number): void {
  handle
    .update(ingredientPurchase)
    .set({ shoppingItemId: null })
    .where(eq(ingredientPurchase.shoppingItemId, itemId))
    .run();
}
