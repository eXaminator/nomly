import { and, asc, desc, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  category,
  ingredient,
  ingredientPurchase,
  supermarketCategory,
  supermarketWalkCorrection,
  supermarketWalkCorrectionItem,
} from "../../db/schema.ts";
import {
  MAX_CORRECTIONS,
  WINDOW_SECONDS,
  computeLearnedOrder,
  computeWalkOrder,
  hasLearnedOrder,
  type LearnedOrder,
  type PurchaseRow,
  type WalkCorrection,
  type WalkOrderDetail,
} from "./learned-order.ts";

/** Purchase rows within the window, per store (one store when given). */
function loadPurchaseRows(
  nowSeconds: number,
  supermarketId?: number,
): Map<number, PurchaseRow[]> {
  const rows = db
    .select({
      id: ingredientPurchase.id,
      supermarketId: ingredientPurchase.supermarketId,
      ingredientId: ingredientPurchase.ingredientId,
      categoryId: ingredient.defaultCategoryId,
      purchasedAt: ingredientPurchase.purchasedAt,
      userId: ingredientPurchase.userId,
    })
    .from(ingredientPurchase)
    .innerJoin(ingredient, eq(ingredient.id, ingredientPurchase.ingredientId))
    .where(
      and(
        supermarketId != null
          ? eq(ingredientPurchase.supermarketId, supermarketId)
          : isNotNull(ingredientPurchase.supermarketId),
        gt(ingredientPurchase.purchasedAt, nowSeconds - WINDOW_SECONDS),
      ),
    )
    .orderBy(
      asc(ingredientPurchase.supermarketId),
      asc(ingredientPurchase.purchasedAt),
      asc(ingredientPurchase.id),
    )
    .all();

  const byStore = new Map<number, PurchaseRow[]>();
  for (const r of rows) {
    const storeId = r.supermarketId as number;
    const list = byStore.get(storeId) ?? [];
    list.push({
      id: r.id,
      ingredientId: r.ingredientId,
      categoryId: r.categoryId,
      purchasedAt: r.purchasedAt,
      userId: r.userId,
    });
    byStore.set(storeId, list);
  }
  return byStore;
}

/**
 * The newest {@link MAX_CORRECTIONS} walk corrections within the window, per
 * store (one store when given), with each article's current category.
 */
export function loadWalkCorrections(
  nowSeconds: number = Math.floor(Date.now() / 1000),
  supermarketId?: number,
): Map<number, WalkCorrection[]> {
  const heads = db
    .select({
      id: supermarketWalkCorrection.id,
      supermarketId: supermarketWalkCorrection.supermarketId,
      createdAt: supermarketWalkCorrection.createdAt,
    })
    .from(supermarketWalkCorrection)
    .where(
      and(
        supermarketId != null
          ? eq(supermarketWalkCorrection.supermarketId, supermarketId)
          : undefined,
        gt(supermarketWalkCorrection.createdAt, nowSeconds - WINDOW_SECONDS),
      ),
    )
    .orderBy(
      desc(supermarketWalkCorrection.createdAt),
      desc(supermarketWalkCorrection.id),
    )
    .all();
  const kept: typeof heads = [];
  const perStore = new Map<number, number>();
  for (const h of heads) {
    const n = perStore.get(h.supermarketId) ?? 0;
    if (n >= MAX_CORRECTIONS) continue;
    perStore.set(h.supermarketId, n + 1);
    kept.push(h);
  }
  const out = new Map<number, WalkCorrection[]>();
  if (kept.length === 0) return out;

  const items = db
    .select({
      correctionId: supermarketWalkCorrectionItem.correctionId,
      ingredientId: supermarketWalkCorrectionItem.ingredientId,
      categoryId: ingredient.defaultCategoryId,
      moved: supermarketWalkCorrectionItem.moved,
    })
    .from(supermarketWalkCorrectionItem)
    .innerJoin(
      ingredient,
      eq(ingredient.id, supermarketWalkCorrectionItem.ingredientId),
    )
    .where(
      inArray(
        supermarketWalkCorrectionItem.correctionId,
        kept.map((h) => h.id),
      ),
    )
    .orderBy(
      asc(supermarketWalkCorrectionItem.correctionId),
      asc(supermarketWalkCorrectionItem.position),
    )
    .all();
  const itemsOf = new Map<number, WalkCorrection["items"]>();
  for (const i of items) {
    const list = itemsOf.get(i.correctionId) ?? [];
    list.push({
      ingredientId: i.ingredientId,
      categoryId: i.categoryId,
      moved: i.moved,
    });
    itemsOf.set(i.correctionId, list);
  }
  for (const h of kept) {
    const list = out.get(h.supermarketId) ?? [];
    list.push({ createdAt: h.createdAt, items: itemsOf.get(h.id) ?? [] });
    out.set(h.supermarketId, list);
  }
  return out;
}

/** Each store's configured category order (category ids, first → last). */
function loadConfiguredCategoryOrders(
  supermarketId?: number,
): Map<number, number[]> {
  const rows = db
    .select({
      supermarketId: supermarketCategory.supermarketId,
      categoryId: supermarketCategory.categoryId,
    })
    .from(supermarketCategory)
    .where(
      supermarketId != null
        ? eq(supermarketCategory.supermarketId, supermarketId)
        : undefined,
    )
    .orderBy(asc(supermarketCategory.supermarketId), asc(supermarketCategory.sortOrder))
    .all();
  const out = new Map<number, number[]>();
  for (const r of rows) {
    const list = out.get(r.supermarketId) ?? [];
    list.push(r.categoryId);
    out.set(r.supermarketId, list);
  }
  return out;
}

/**
 * Learned order of every supermarket with check-off history or walk
 * corrections in the last {@link WINDOW_SECONDS}. Stores without either are
 * absent.
 */
export function loadLearnedOrders(
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Map<number, LearnedOrder> {
  const rowsByStore = loadPurchaseRows(nowSeconds);
  const correctionsByStore = loadWalkCorrections(nowSeconds);
  const configured = loadConfiguredCategoryOrders();
  const storeIds = new Set([...rowsByStore.keys(), ...correctionsByStore.keys()]);
  const result = new Map<number, LearnedOrder>();
  for (const storeId of storeIds) {
    const order = computeLearnedOrder(
      rowsByStore.get(storeId) ?? [],
      correctionsByStore.get(storeId) ?? [],
      { configuredCategoryOrder: configured.get(storeId) },
    );
    if (hasLearnedOrder(order)) result.set(storeId, order);
  }
  return result;
}

export type WalkOrderEntry = WalkOrderDetail & {
  name: string;
  categoryId: number | null;
  categoryName: string | null;
};

export type WalkOrder = {
  items: WalkOrderEntry[];
  /** When the newest correction in the window was saved, or null. */
  correctedAt: number | null;
};

/** The full current walking order of one store, for the "Laufweg" editor. */
export function loadWalkOrder(
  supermarketId: number,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): WalkOrder {
  const rows = loadPurchaseRows(nowSeconds, supermarketId).get(supermarketId) ?? [];
  const corrections =
    loadWalkCorrections(nowSeconds, supermarketId).get(supermarketId) ?? [];
  const details = computeWalkOrder(rows, corrections, {
    configuredCategoryOrder: loadConfiguredCategoryOrders(supermarketId).get(
      supermarketId,
    ),
  });
  const ids = details.map((d) => d.ingredientId);
  if (ids.length === 0) return { items: [], correctedAt: null };
  const info = new Map(
    db
      .select({
        id: ingredient.id,
        name: ingredient.name,
        categoryId: ingredient.defaultCategoryId,
        categoryName: category.name,
      })
      .from(ingredient)
      .leftJoin(category, eq(category.id, ingredient.defaultCategoryId))
      .where(inArray(ingredient.id, ids))
      .all()
      .map((r) => [r.id, r]),
  );
  const items: WalkOrderEntry[] = [];
  for (const detail of details) {
    const r = info.get(detail.ingredientId);
    if (!r) continue;
    items.push({
      ...detail,
      name: r.name,
      categoryId: r.categoryId,
      categoryName: r.categoryName,
    });
  }
  const correctedAt = corrections.length
    ? Math.max(...corrections.map((c) => c.createdAt))
    : null;
  return { items, correctedAt };
}

/**
 * Saves a hand correction for one store: the list as the user left it
 * (articles first → last) and which of them they moved. Only the moved ones
 * get placed by it — see `computeLearnedOrder`. Unknown article ids are
 * dropped, duplicates keep their first position; nothing is saved without a
 * moved article.
 */
export function saveWalkCorrection(
  supermarketId: number,
  ingredientIds: number[],
  movedIds: number[],
  userId: string | null,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): void {
  const unique = [...new Set(ingredientIds)];
  const known = new Set(
    unique.length
      ? db
          .select({ id: ingredient.id })
          .from(ingredient)
          .where(inArray(ingredient.id, unique))
          .all()
          .map((r) => r.id)
      : [],
  );
  const ordered = unique.filter((id) => known.has(id));
  const moved = new Set(movedIds);
  if (ordered.length < 2 || !ordered.some((id) => moved.has(id))) return;
  db.transaction((tx) => {
    const { id } = tx
      .insert(supermarketWalkCorrection)
      .values({ supermarketId, userId, createdAt: nowSeconds })
      .returning({ id: supermarketWalkCorrection.id })
      .get();
    tx.insert(supermarketWalkCorrectionItem)
      .values(
        ordered.map((ingredientId, position) => ({
          correctionId: id,
          ingredientId,
          position,
          moved: moved.has(ingredientId),
        })),
      )
      .run();
  });
}

/**
 * Per supermarket, the articles checked off there in the last
 * {@link WINDOW_SECONDS} — the store's proven assortment. The store strip
 * ranks stores by how many open articles fall into it, so the stores you
 * actually shop at rise without anyone maintaining availability by hand.
 */
export function loadBoughtIngredientsByStore(
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Map<number, number[]> {
  const rows = db
    .selectDistinct({
      supermarketId: ingredientPurchase.supermarketId,
      ingredientId: ingredientPurchase.ingredientId,
    })
    .from(ingredientPurchase)
    .where(
      and(
        isNotNull(ingredientPurchase.supermarketId),
        gt(ingredientPurchase.purchasedAt, nowSeconds - WINDOW_SECONDS),
      ),
    )
    .all();
  const out = new Map<number, number[]>();
  for (const r of rows) {
    const storeId = r.supermarketId as number;
    const list = out.get(storeId) ?? [];
    list.push(r.ingredientId);
    out.set(storeId, list);
  }
  return out;
}
