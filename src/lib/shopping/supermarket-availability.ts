/**
 * Pure helper for the shopping-list supermarket selector: how many
 * still-needed items each supermarket carries. Mirrors the unchecked-item
 * visibility rules in `groupByCategory` (shopping-list-view) so the count a
 * store shows matches what you'd actually see after selecting it.
 *
 * No DB / React — the inputs are plain shapes (ShoppingItemView and
 * SupermarketSummary satisfy them structurally), which keeps it unit-testable.
 */

import { isSkippedToday, localDateIso } from "./local-date.ts";

export type NeededItem = {
  /** The article (ingredient id); matched against a store's bought list. */
  refId?: number;
  checked: boolean;
  categoryId: number | null;
  unavailableSupermarketIds: number[];
  /** "Gab es hier heute nicht" markers; only today's hide the item. */
  skippedAt?: ReadonlyArray<{ supermarketId: number; on: string }>;
};

export type SupermarketCarry = {
  id: number;
  categories: ReadonlyArray<{ categoryId: number }>;
  /** Articles checked off at this store recently (see group-items). */
  boughtIngredientIds?: ReadonlyArray<number>;
};

export type NeededCounts = {
  /** Unchecked items the store carries — the number on its badge. */
  total: Map<number, number>;
  /** Of those, the ones already bought there before: past availability,
   *  which ranks the store strip. Stores you go to often have bought more,
   *  so they rise on their own; specialty shops only for what they sold. */
  proven: Map<number, number>;
};

/**
 * Returns a Map of supermarket id → count of unchecked items that store
 * carries. A store carries an item when it isn't marked unavailable there,
 * wasn't skipped there on `today`, and either the item is uncategorized
 * (shows everywhere) or the item's category is in the store's ordering.
 */
export function countNeededItemsPerSupermarket(
  items: ReadonlyArray<NeededItem>,
  supermarkets: ReadonlyArray<SupermarketCarry>,
  today: string = localDateIso(),
): Map<number, number> {
  return countNeededAndProven(items, supermarkets, today).total;
}

/** {@link countNeededItemsPerSupermarket} plus the "bought here before" share. */
export function countNeededAndProven(
  items: ReadonlyArray<NeededItem>,
  supermarkets: ReadonlyArray<SupermarketCarry>,
  today: string = localDateIso(),
): NeededCounts {
  const counts = new Map<number, number>();
  const proven = new Map<number, number>();
  const carriedById = new Map<number, Set<number>>();
  const boughtById = new Map<number, Set<number>>();
  for (const s of supermarkets) {
    counts.set(s.id, 0);
    proven.set(s.id, 0);
    carriedById.set(s.id, new Set(s.categories.map((c) => c.categoryId)));
    boughtById.set(s.id, new Set(s.boughtIngredientIds ?? []));
  }

  for (const item of items) {
    if (item.checked) continue;
    const unavailable = new Set(item.unavailableSupermarketIds);
    for (const s of supermarkets) {
      if (unavailable.has(s.id)) continue;
      if (isSkippedToday(item, s.id, today)) continue;
      if (
        item.categoryId != null &&
        !carriedById.get(s.id)!.has(item.categoryId)
      ) {
        continue;
      }
      counts.set(s.id, counts.get(s.id)! + 1);
      if (item.refId != null && boughtById.get(s.id)!.has(item.refId)) {
        proven.set(s.id, proven.get(s.id)! + 1);
      }
    }
  }

  return { total: counts, proven };
}
