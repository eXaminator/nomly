import type { SupermarketSummary } from "./group-items";

/**
 * Stores that still have something to buy, most items first (ties by name) —
 * the order of the shopping list's store strip and of the done screen's
 * "noch zu erledigen" logos. `keepId` (the selected store) stays in even once
 * it is down to zero, so the active filter never vanishes from under the user.
 */
export function storesWithItems<S extends Pick<SupermarketSummary, "id" | "name">>(
  supermarkets: S[],
  neededCounts: Map<number, number>,
  keepId: number | null = null,
): Array<S & { count: number }> {
  return supermarkets
    .map((s) => ({ ...s, count: neededCounts.get(s.id) ?? 0 }))
    .filter((s) => s.count > 0 || s.id === keepId)
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.name.localeCompare(b.name, "de", { sensitivity: "base" }),
    );
}
