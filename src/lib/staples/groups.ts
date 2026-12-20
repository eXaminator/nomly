import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  ingredient,
  shoppingItemStapleSource,
  stapleGroup,
  stapleGroupItem,
  unit,
} from "../../db/schema.ts";
import { cleanupOrphanShoppingItems } from "../shopping/cleanup.ts";

export type StapleGroupErrorCode =
  | "duplicate_name"
  | "duplicate_ingredient"
  | "incomplete_amount"
  | "not_found";

export class StapleGroupError extends Error {
  code: StapleGroupErrorCode;
  status: number;
  constructor(code: StapleGroupErrorCode, message: string, status = 400) {
    super(message);
    this.name = "StapleGroupError";
    this.code = code;
    this.status = status;
  }
}

export type StapleGroupSummary = {
  id: number;
  name: string;
  sortOrder: number;
  /** Offer only due articles when adding (see `stapleGroup.filterByCadence`). */
  filterByCadence: boolean;
  itemCount: number;
};

export type StapleGroupItemDetail = {
  id: number;
  ingredientId: number;
  ingredientName: string;
  ingredientCategoryName: string | null;
  quantity: number | null;
  unitId: number | null;
  unitName: string | null;
  note: string | null;
  sortOrder: number;
};

export type StapleGroupDetail = {
  id: number;
  name: string;
  sortOrder: number;
  filterByCadence: boolean;
  items: StapleGroupItemDetail[];
};

export type CreateGroupResult = {
  id: number;
  name: string;
  sortOrder: number;
};

export function createGroup(name: string): CreateGroupResult {
  const trimmed = name.trim();
  if (trimmed === "") {
    throw new StapleGroupError("duplicate_name", "Name darf nicht leer sein");
  }
  const existing = db
    .select({ id: stapleGroup.id })
    .from(stapleGroup)
    .where(eq(stapleGroup.name, trimmed))
    .get();
  if (existing) {
    throw new StapleGroupError("duplicate_name", "Name bereits vergeben", 409);
  }
  const maxSort =
    db
      .select({ max: sql<number | null>`MAX(${stapleGroup.sortOrder})` })
      .from(stapleGroup)
      .get()?.max ?? -1;
  const sortOrder = maxSort + 1;
  const inserted = db
    .insert(stapleGroup)
    .values({ name: trimmed, sortOrder })
    .returning({ id: stapleGroup.id })
    .all()[0];
  return { id: inserted.id, name: trimmed, sortOrder };
}

export function renameGroup(id: number, name: string): void {
  updateGroup(id, { name });
}

/** Rename a group and/or change its settings; omitted fields stay as they are. */
export function updateGroup(
  id: number,
  patch: { name?: string; filterByCadence?: boolean },
): void {
  const set: Partial<typeof stapleGroup.$inferInsert> = {};
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (trimmed === "") {
      throw new StapleGroupError("duplicate_name", "Name darf nicht leer sein");
    }
    const conflict = db
      .select({ id: stapleGroup.id })
      .from(stapleGroup)
      .where(eq(stapleGroup.name, trimmed))
      .get();
    if (conflict && conflict.id !== id) {
      throw new StapleGroupError("duplicate_name", "Name bereits vergeben", 409);
    }
    set.name = trimmed;
  }
  if (patch.filterByCadence !== undefined) set.filterByCadence = patch.filterByCadence;
  const result = db
    .update(stapleGroup)
    .set({ ...set, updatedAt: sql`unixepoch()` })
    .where(eq(stapleGroup.id, id))
    .run();
  if (result.changes === 0) {
    throw new StapleGroupError("not_found", "Gruppe nicht gefunden", 404);
  }
}

export function listGroups(): StapleGroupSummary[] {
  const heads = db
    .select({
      id: stapleGroup.id,
      name: stapleGroup.name,
      sortOrder: stapleGroup.sortOrder,
      filterByCadence: stapleGroup.filterByCadence,
    })
    .from(stapleGroup)
    .orderBy(asc(stapleGroup.sortOrder), asc(stapleGroup.name))
    .all();
  if (heads.length === 0) return [];
  const counts = db
    .select({
      groupId: stapleGroupItem.groupId,
      count: sql<number>`COUNT(*)`,
    })
    .from(stapleGroupItem)
    .groupBy(stapleGroupItem.groupId)
    .all();
  const byGroup = new Map(counts.map((c) => [c.groupId, Number(c.count)]));
  return heads.map((h) => ({ ...h, itemCount: byGroup.get(h.id) ?? 0 }));
}

export function getGroup(id: number): StapleGroupDetail | null {
  const head = db
    .select()
    .from(stapleGroup)
    .where(eq(stapleGroup.id, id))
    .get();
  if (!head) return null;
  const items = db
    .select({
      id: stapleGroupItem.id,
      ingredientId: stapleGroupItem.ingredientId,
      ingredientName: ingredient.name,
      ingredientCategoryName: sql<string | null>`(SELECT name FROM category WHERE category.id = ${ingredient.defaultCategoryId})`,
      quantity: stapleGroupItem.quantity,
      unitId: stapleGroupItem.unitId,
      unitName: sql<string | null>`(SELECT name FROM unit WHERE unit.id = ${stapleGroupItem.unitId})`,
      note: stapleGroupItem.note,
      sortOrder: stapleGroupItem.sortOrder,
    })
    .from(stapleGroupItem)
    .innerJoin(ingredient, eq(ingredient.id, stapleGroupItem.ingredientId))
    .where(eq(stapleGroupItem.groupId, id))
    .orderBy(asc(stapleGroupItem.sortOrder), asc(ingredient.name))
    .all();
  return {
    id: head.id,
    name: head.name,
    sortOrder: head.sortOrder,
    filterByCadence: head.filterByCadence,
    items,
  };
}

export function reorderGroups(orderedIds: number[]): void {
  db.transaction((tx) => {
    orderedIds.forEach((id, idx) => {
      tx.update(stapleGroup)
        .set({ sortOrder: idx, updatedAt: sql`unixepoch()` })
        .where(eq(stapleGroup.id, id))
        .run();
    });
  });
}

export type DeleteGroupResult = {
  shoppingItemsRemoved: number;
};

export function deleteGroup(id: number): DeleteGroupResult {
  return db.transaction((tx) => {
    // Capture which shopping items currently get a contribution from this
    // group BEFORE the cascade fires so the orphan-cleanup helper can re-check
    // them once the source rows are gone.
    const touched = tx
      .select({ itemId: shoppingItemStapleSource.itemId })
      .from(shoppingItemStapleSource)
      .where(eq(shoppingItemStapleSource.stapleGroupId, id))
      .all();
    const itemIds = Array.from(new Set(touched.map((r) => r.itemId)));
    const deleteResult = tx
      .delete(stapleGroup)
      .where(eq(stapleGroup.id, id))
      .run();
    if (deleteResult.changes === 0) {
      throw new StapleGroupError("not_found", "Gruppe nicht gefunden", 404);
    }
    const cleanup = cleanupOrphanShoppingItems(tx, itemIds);
    return { shoppingItemsRemoved: cleanup.itemsDeleted };
  });
}

export type AddGroupItemInput = {
  ingredientId: number;
  quantity?: number | null;
  unitId?: number | null;
  note?: string | null;
};

export type AddGroupItemResult = {
  id: number;
};

export function addGroupItem(
  groupId: number,
  input: AddGroupItemInput,
): AddGroupItemResult {
  validateAmount(input.quantity ?? null, input.unitId ?? null);
  const existing = db
    .select({ id: stapleGroupItem.id })
    .from(stapleGroupItem)
    .where(
      sql`${stapleGroupItem.groupId} = ${groupId} AND ${stapleGroupItem.ingredientId} = ${input.ingredientId}`,
    )
    .get();
  if (existing) {
    throw new StapleGroupError(
      "duplicate_ingredient",
      "Zutat ist bereits in dieser Gruppe",
      409,
    );
  }
  const maxSort =
    db
      .select({
        max: sql<number | null>`MAX(${stapleGroupItem.sortOrder})`,
      })
      .from(stapleGroupItem)
      .where(eq(stapleGroupItem.groupId, groupId))
      .get()?.max ?? -1;
  const inserted = db
    .insert(stapleGroupItem)
    .values({
      groupId,
      ingredientId: input.ingredientId,
      quantity: input.quantity ?? null,
      unitId: input.unitId ?? null,
      note: input.note ?? null,
      sortOrder: maxSort + 1,
    })
    .returning({ id: stapleGroupItem.id })
    .all()[0];
  return { id: inserted.id };
}

export type AddIngredientsEntry = {
  ingredientId: number;
  /** Preset amount; both left out = 1 of the article's default unit (no
   *  amount without one). Otherwise both or neither, like a single item. */
  quantity?: number | null;
  unitId?: number | null;
};

export type AddIngredientsResult = {
  /** Articles newly put into the group. */
  addedIds: number[];
  /** Articles that were already in the group — left as they are. */
  skippedIds: number[];
};

/**
 * Put several articles into a group at once (the article list's multi-select),
 * each with its own amount. An entry without an amount gets "1 ⟨Standard-
 * Einheit⟩" (or none when the article has no default unit). Articles already in
 * the group are skipped, so their amount and note stay. New items go to the
 * end, in the given order; a later duplicate entry for the same article is
 * ignored.
 */
export function addIngredientsToGroup(
  groupId: number,
  entries: AddIngredientsEntry[],
): AddIngredientsResult {
  const group = db
    .select({ id: stapleGroup.id })
    .from(stapleGroup)
    .where(eq(stapleGroup.id, groupId))
    .get();
  if (!group) {
    throw new StapleGroupError("not_found", "Gruppe nicht gefunden", 404);
  }
  const byId = new Map<number, AddIngredientsEntry>();
  for (const e of entries) if (!byId.has(e.ingredientId)) byId.set(e.ingredientId, e);
  const wanted = Array.from(byId.keys());
  if (wanted.length === 0) return { addedIds: [], skippedIds: [] };

  const articles = db
    .select({ id: ingredient.id, defaultUnitId: ingredient.defaultUnitId })
    .from(ingredient)
    .where(inArray(ingredient.id, wanted))
    .all();
  if (articles.length !== wanted.length) {
    const have = new Set(articles.map((a) => a.id));
    const missing = wanted.filter((i) => !have.has(i));
    throw new StapleGroupError(
      "not_found",
      `Unbekannte Artikel: ${missing.join(", ")}`,
      404,
    );
  }
  const defaultUnit = new Map(articles.map((a) => [a.id, a.defaultUnitId]));

  const amounts = new Map<number, { quantity: number | null; unitId: number | null }>();
  for (const id of wanted) {
    const e = byId.get(id)!;
    if (e.quantity === undefined && e.unitId === undefined) {
      const unitId = defaultUnit.get(id) ?? null;
      amounts.set(id, { quantity: unitId != null ? 1 : null, unitId });
    } else {
      const amount = { quantity: e.quantity ?? null, unitId: e.unitId ?? null };
      validateAmount(amount.quantity, amount.unitId);
      amounts.set(id, amount);
    }
  }
  const unitIds = Array.from(
    new Set([...amounts.values()].map((a) => a.unitId).filter((u): u is number => u != null)),
  );
  if (unitIds.length > 0) {
    const found = db
      .select({ id: unit.id })
      .from(unit)
      .where(inArray(unit.id, unitIds))
      .all();
    if (found.length !== unitIds.length) {
      throw new StapleGroupError("not_found", "Einheit nicht gefunden", 404);
    }
  }

  return db.transaction((tx) => {
    const present = new Set(
      tx
        .select({ ingredientId: stapleGroupItem.ingredientId })
        .from(stapleGroupItem)
        .where(eq(stapleGroupItem.groupId, groupId))
        .all()
        .map((r) => r.ingredientId),
    );
    const maxSort =
      tx
        .select({ max: sql<number | null>`MAX(${stapleGroupItem.sortOrder})` })
        .from(stapleGroupItem)
        .where(eq(stapleGroupItem.groupId, groupId))
        .get()?.max ?? -1;
    const addedIds = wanted.filter((i) => !present.has(i));
    const skippedIds = wanted.filter((i) => present.has(i));
    if (addedIds.length > 0) {
      tx.insert(stapleGroupItem)
        .values(
          addedIds.map((ingredientId, i) => ({
            groupId,
            ingredientId,
            ...amounts.get(ingredientId)!,
            note: null,
            sortOrder: maxSort + 1 + i,
          })),
        )
        .run();
    }
    return { addedIds, skippedIds };
  });
}

export type UpdateGroupItemInput = {
  ingredientId?: number;
  quantity?: number | null;
  unitId?: number | null;
  note?: string | null;
  sortOrder?: number;
};

export function updateGroupItem(
  itemId: number,
  input: UpdateGroupItemInput,
): void {
  const current = db
    .select()
    .from(stapleGroupItem)
    .where(eq(stapleGroupItem.id, itemId))
    .get();
  if (!current) {
    throw new StapleGroupError("not_found", "Eintrag nicht gefunden", 404);
  }
  if (
    input.ingredientId !== undefined &&
    input.ingredientId !== current.ingredientId
  ) {
    const collision = db
      .select({ id: stapleGroupItem.id })
      .from(stapleGroupItem)
      .where(
        sql`${stapleGroupItem.groupId} = ${current.groupId} AND ${stapleGroupItem.ingredientId} = ${input.ingredientId}`,
      )
      .get();
    if (collision && collision.id !== itemId) {
      throw new StapleGroupError(
        "duplicate_ingredient",
        "Zutat ist bereits in dieser Gruppe",
        409,
      );
    }
  }
  const nextQuantity =
    input.quantity === undefined ? current.quantity : input.quantity;
  const nextUnitId =
    input.unitId === undefined ? current.unitId : input.unitId;
  validateAmount(nextQuantity, nextUnitId);
  const patch: Partial<typeof stapleGroupItem.$inferInsert> = {};
  if (input.ingredientId !== undefined) patch.ingredientId = input.ingredientId;
  if (input.quantity !== undefined) patch.quantity = input.quantity;
  if (input.unitId !== undefined) patch.unitId = input.unitId;
  if (input.note !== undefined) patch.note = input.note;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  if (Object.keys(patch).length === 0) return;
  db.update(stapleGroupItem)
    .set(patch)
    .where(eq(stapleGroupItem.id, itemId))
    .run();
}

export function deleteGroupItem(itemId: number): void {
  const result = db
    .delete(stapleGroupItem)
    .where(eq(stapleGroupItem.id, itemId))
    .run();
  if (result.changes === 0) {
    throw new StapleGroupError("not_found", "Eintrag nicht gefunden", 404);
  }
}

function validateAmount(
  quantity: number | null,
  unitId: number | null,
): void {
  const hasQ = quantity != null;
  const hasU = unitId != null;
  if (hasQ !== hasU) {
    throw new StapleGroupError(
      "incomplete_amount",
      "Menge und Einheit müssen beide gesetzt oder beide leer sein",
    );
  }
}
