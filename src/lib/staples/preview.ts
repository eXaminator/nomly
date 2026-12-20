import { inArray } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { shoppingItemStapleSource } from "../../db/schema.ts";
import { loadPurchaseStats } from "../ingredients/purchase-stats.ts";
import { cadenceDue } from "../shopping/due-soon.ts";
import { getGroup, listGroups } from "./groups.ts";

/**
 * Where an article stands by its buying cadence:
 * - `due`: next purchase (last + average gap) falls within the window or is past;
 * - `later`: not due yet;
 * - `unknown`: too little history for an average (fewer than 3 purchase days).
 */
export type StapleItemCadence = {
  status: "due" | "later" | "unknown";
  lastPurchasedAt: number | null;
  averageIntervalDays: number | null;
  /** Whole days until due (negative = overdue); null when `unknown`. */
  dueInDays: number | null;
};

export type StaplePreviewItem = {
  stapleGroupItemId: number;
  ingredientId: number;
  ingredientName: string;
  quantity: number | null;
  unitId: number | null;
  unitName: string | null;
  note: string | null;
  cadence: StapleItemCadence;
};

export type StaplePreviewGroup = {
  stapleGroupId: number;
  name: string;
  /**
   * Offer only `due` and `unknown` items by default; `later` ones stay
   * available behind "alle anzeigen". The `cadence` is filled either way.
   */
  filterByCadence: boolean;
  /** True when this group already has at least one contribution on the list. */
  alreadyOnList: boolean;
  items: StaplePreviewItem[];
};

/**
 * Every standard list ("Standardliste" / staple group) with its items — the
 * data behind the meals-style add dialog, where the user selects/deselects
 * individual items (and whole lists) before adding. `alreadyOnList` mirrors
 * the meals preview badge. Each item carries its buying cadence relative to
 * a `withinDays` window (the planner's visible days, like "fällige Zutaten").
 */
export function previewStapleGroups(
  withinDays: number,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): StaplePreviewGroup[] {
  const groups = listGroups();
  if (groups.length === 0) return [];
  const details = groups.map((g) => getGroup(g.id));
  const stats = loadPurchaseStats(
    details.flatMap((d) => d?.items.map((it) => it.ingredientId) ?? []),
  );
  function cadenceOf(ingredientId: number): StapleItemCadence {
    const s = stats.get(ingredientId);
    const lastPurchasedAt = s?.lastPurchasedAt ?? null;
    const averageIntervalDays = s?.averageIntervalDays ?? null;
    const d = s ? cadenceDue(s, withinDays, nowSeconds) : null;
    if (!d) return { status: "unknown", lastPurchasedAt, averageIntervalDays, dueInDays: null };
    return {
      status: d.due ? "due" : "later",
      lastPurchasedAt,
      averageIntervalDays,
      dueInDays: d.dueInDays,
    };
  }

  const onListRows = db
    .select({ stapleGroupId: shoppingItemStapleSource.stapleGroupId })
    .from(shoppingItemStapleSource)
    .where(
      inArray(
        shoppingItemStapleSource.stapleGroupId,
        groups.map((g) => g.id),
      ),
    )
    .all();
  const onList = new Set(onListRows.map((r) => r.stapleGroupId));

  return groups.map((g, i) => {
    const detail = details[i];
    return {
      stapleGroupId: g.id,
      name: g.name,
      filterByCadence: g.filterByCadence,
      alreadyOnList: onList.has(g.id),
      items: (detail?.items ?? []).map((it) => ({
        stapleGroupItemId: it.id,
        ingredientId: it.ingredientId,
        ingredientName: it.ingredientName,
        quantity: it.quantity,
        unitId: it.unitId,
        unitName: it.unitName,
        note: it.note,
        cadence: cadenceOf(it.ingredientId),
      })),
    };
  });
}
