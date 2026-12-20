import { z } from "zod";

import { GET as categoryPickerList, POST as categoryQuickCreate } from "@/app/api/v1/categories/route";
import { POST as categoryBulk } from "@/app/api/v1/categories/bulk/route";
import { GET as categoryImpact } from "@/app/api/v1/categories/impact/route";
import { GET as categoryList, POST as categoryCreate } from "@/app/api/v1/categories/manage/route";
import {
  DELETE as categoryDelete,
  GET as categoryGet,
  PATCH as categoryUpdate,
} from "@/app/api/v1/categories/manage/[id]/route";
import { POST as categoryMerge } from "@/app/api/v1/categories/merge/route";
import { POST as ingredientBulk } from "@/app/api/v1/ingredients/bulk/route";
import { GET as ingredientImpact } from "@/app/api/v1/ingredients/impact/route";
import { GET as ingredientList, POST as ingredientCreate } from "@/app/api/v1/ingredients/manage/route";
import {
  DELETE as ingredientDelete,
  GET as ingredientGet,
  PATCH as ingredientUpdate,
} from "@/app/api/v1/ingredients/manage/[id]/route";
import { POST as ingredientMerge } from "@/app/api/v1/ingredients/merge/route";
import { GET as quantifierPickerList } from "@/app/api/v1/quantifiers/route";
import { GET as quantifierImpact } from "@/app/api/v1/quantifiers/impact/route";
import { GET as quantifierList, POST as quantifierCreate } from "@/app/api/v1/quantifiers/manage/route";
import {
  DELETE as quantifierDelete,
  GET as quantifierGet,
  PATCH as quantifierUpdate,
} from "@/app/api/v1/quantifiers/manage/[id]/route";
import { POST as supermarketBulk } from "@/app/api/v1/supermarkets/bulk/route";
import { GET as supermarketImpact } from "@/app/api/v1/supermarkets/impact/route";
import { GET as supermarketList, POST as supermarketCreate } from "@/app/api/v1/supermarkets/manage/route";
import {
  DELETE as supermarketDelete,
  GET as supermarketGet,
  PATCH as supermarketUpdate,
} from "@/app/api/v1/supermarkets/manage/[id]/route";
import { GET as supermarketWalkOrder } from "@/app/api/v1/supermarkets/manage/[id]/walk-order/route";
import { POST as supermarketMerge } from "@/app/api/v1/supermarkets/merge/route";
import { GET as tagPickerList } from "@/app/api/v1/tags/route";
import { GET as tagImpact } from "@/app/api/v1/tags/impact/route";
import { GET as tagList, POST as tagCreate } from "@/app/api/v1/tags/manage/route";
import {
  DELETE as tagDelete,
  GET as tagGet,
  PATCH as tagUpdate,
} from "@/app/api/v1/tags/manage/[id]/route";
import { POST as tagMerge } from "@/app/api/v1/tags/merge/route";
import { GET as unitPickerList } from "@/app/api/v1/units/route";
import { GET as unitImpact } from "@/app/api/v1/units/impact/route";
import { GET as unitList, POST as unitCreate } from "@/app/api/v1/units/manage/route";
import {
  DELETE as unitDelete,
  GET as unitGet,
  PATCH as unitUpdate,
} from "@/app/api/v1/units/manage/[id]/route";
import { POST as unitMerge } from "@/app/api/v1/units/merge/route";
import { callRoute, type RouteHandler, type RouteResult } from "../call-route";
import { defineTool } from "../tool";

/**
 * Stammdaten (master data): the six kinds of reference records recipes, the
 * plan and the shopping list are built on. Every kind has the same
 * `/<plural>/manage`, `/<plural>/impact` routes; merge and bulk exist only for
 * some kinds. The tools pick the route by `kind`; bodies go to the route as-is
 * and the route validates them.
 */

const KINDS = ["ingredient", "category", "unit", "tag", "supermarket", "quantifier"] as const;
type Kind = (typeof KINDS)[number];

type IdHandler = RouteHandler<{ id: string }>;

const ROUTES: Record<
  Kind,
  {
    plural: string;
    list: RouteHandler;
    create: RouteHandler;
    get: IdHandler;
    update: IdHandler;
    delete: IdHandler;
    impact: RouteHandler;
    merge?: RouteHandler;
    bulk?: RouteHandler;
  }
> = {
  ingredient: {
    plural: "ingredients",
    list: ingredientList,
    create: ingredientCreate,
    get: ingredientGet,
    update: ingredientUpdate,
    delete: ingredientDelete,
    impact: ingredientImpact,
    merge: ingredientMerge,
    bulk: ingredientBulk,
  },
  category: {
    plural: "categories",
    list: categoryList,
    create: categoryCreate,
    get: categoryGet,
    update: categoryUpdate,
    delete: categoryDelete,
    impact: categoryImpact,
    merge: categoryMerge,
    bulk: categoryBulk,
  },
  unit: {
    plural: "units",
    list: unitList,
    create: unitCreate,
    get: unitGet,
    update: unitUpdate,
    delete: unitDelete,
    impact: unitImpact,
    merge: unitMerge,
  },
  tag: {
    plural: "tags",
    list: tagList,
    create: tagCreate,
    get: tagGet,
    update: tagUpdate,
    delete: tagDelete,
    impact: tagImpact,
    merge: tagMerge,
  },
  supermarket: {
    plural: "supermarkets",
    list: supermarketList,
    create: supermarketCreate,
    get: supermarketGet,
    update: supermarketUpdate,
    delete: supermarketDelete,
    impact: supermarketImpact,
    merge: supermarketMerge,
    bulk: supermarketBulk,
  },
  quantifier: {
    plural: "quantifiers",
    list: quantifierList,
    create: quantifierCreate,
    get: quantifierGet,
    update: quantifierUpdate,
    delete: quantifierDelete,
    impact: quantifierImpact,
  },
};

const MERGE_KINDS = KINDS.filter((k) => ROUTES[k].merge);
const BULK_KINDS = KINDS.filter((k) => ROUTES[k].bulk);

function badRequest(error: string): RouteResult {
  return { status: 400, ok: false, data: { error } };
}

const KIND_GLOSSARY =
  "Kinds: `ingredient` = an article (Zutat/Artikel) that recipe lines, staples and shopping items " +
  "reference, with aliases, default unit/category, unit conversions and diet class; " +
  "`category` = a shop-aisle grouping of articles (Obst & Gemüse, Kühlregal …) that supermarkets " +
  "order to sort the shopping list; `unit` = a unit of measure (g, ml, Stück, Dose) with a " +
  "dimension and a conversion factor to its base unit; `tag` = a label on recipes; " +
  "`supermarket` = a store with its own category order and walking order; `quantifier` = a word " +
  "amount in recipe lines (\"eine Prise\", \"ein paar\") with an optional numeric value.";

const kind = z.enum(KINDS).describe("Which kind of master data record.");
const id = z.number().int().positive();

const DATA_SHAPES =
  "Body per kind (the route validates; unknown fields are ignored): " +
  "ingredient {name, aliases?: string[], aliasUnitDefaults?: [{aliasName, unitId?, unitDisplay?}], " +
  "aliasDisplayNames?: {alias: displayName}, conversions?: [{fromUnitId, toUnitId, factor, isContainer?}] " +
  "(1 fromUnit = factor × toUnit), defaultUnitId?, defaultUnitDisplay?, defaultCategoryId (number|null, required), " +
  "excludeFromShoppingList (boolean, required), dietaryClass ('vegan'|'vegetarian'|'meat'|null, required), " +
  "excludedSupermarketIds?: number[]; create only: isEquipment?; update only: renamePairs?: [{from,to}] with " +
  "propagateRenames?: true to rewrite matching recipe-line names}; " +
  "category {name, aliases?: string[], groupInRecipe?: boolean}; " +
  "unit {name, plural?, aliases?: string[], aliasPlurals?: {alias: plural}, dimension ('mass'|'volume'|'count'), " +
  "baseUnitId (number|null, null = this is a base unit), factor (>0, how many base units one of this is), " +
  "isContainer?, displayFraction?, unspecific?, setAsGlobalDefault?}; " +
  "tag {name}; " +
  "supermarket {name, orderedCategoryIds?: number[] (aisle order, first → last), unavailableIngredientIds?: " +
  "number[], subtitle?, bgColor?, textColor?, logoPath?, logoScale?; update only: walkOrderIngredientIds?: " +
  "number[] = a hand-corrected walking order of articles, saved as a new correction}; " +
  "quantifier {name, value (number|null, null = vague like 'etwas'), aliases?: string[], sortOrder?}.";

const data = z
  .record(z.string(), z.unknown())
  .describe("The record body for this kind; see the tool description for the fields per kind.");

export const masterdataTools = [
  defineTool({
    name: "masterdata_list",
    title: "Stammdaten auflisten",
    description:
      "List master data records of one kind, optionally filtered by a search text `q` (matches names and " +
      "aliases). Returns `{ items }` with ids, names, aliases and usage counts — use it to find the ids " +
      "the other masterdata_* tools (and recipe/shopping tools) need. " +
      KIND_GLOSSARY,
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      kind,
      q: z.string().optional().describe("Search text; omit for all records."),
    }),
    covers: [
      "GET /ingredients/manage",
      "GET /categories/manage",
      "GET /units/manage",
      "GET /tags/manage",
      "GET /supermarkets/manage",
      "GET /quantifiers/manage",
    ],
    run: ({ kind, q }) => {
      const r = ROUTES[kind];
      return callRoute(r.list, { method: "GET", path: `/api/v1/${r.plural}/manage`, query: { q } });
    },
  }),
  defineTool({
    name: "masterdata_lookup",
    title: "Stammdaten-Auswahlliste",
    description:
      "The compact pick lists the recipe editor uses, for kinds category, unit, quantifier and tag. " +
      "category: `{ items: [{id, name}] }`, filtered by `q`. unit: `{ items }` sorted by how often each " +
      "unit is used in recipes (or filtered by `q`); with `unitAliases: true` every unit alias is its own " +
      "option carrying its unit id. quantifier: all quantifiers with name, numeric value and aliases " +
      "(`q` ignored). tag: `{ tags: string[] }`, all tag names (`q` ignored). " +
      "For full records with usage counts use masterdata_list.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      kind: z.enum(["category", "unit", "quantifier", "tag"]),
      q: z.string().optional().describe("Search text (category and unit only)."),
      unitAliases: z.boolean().optional().describe("unit only: list each alias as its own option."),
    }),
    covers: ["GET /categories", "GET /units", "GET /quantifiers", "GET /tags"],
    run: ({ kind, q, unitAliases }) => {
      switch (kind) {
        case "category":
          return callRoute(categoryPickerList, { method: "GET", path: "/api/v1/categories", query: { q } });
        case "unit":
          return callRoute(unitPickerList, {
            method: "GET",
            path: "/api/v1/units",
            query: { q, aliases: unitAliases ? "1" : undefined },
          });
        case "quantifier":
          return callRoute(quantifierPickerList, { method: "GET", path: "/api/v1/quantifiers" });
        case "tag":
          return callRoute(tagPickerList, { method: "GET", path: "/api/v1/tags" });
      }
    },
  }),
  defineTool({
    name: "masterdata_get",
    title: "Stammdaten-Eintrag anzeigen",
    description:
      "One master data record in full (all fields, aliases, usage counts). Call this before " +
      "masterdata_update: an update replaces the whole record, so start from these values. " +
      "With kind `supermarket` and `walkOrder: true` it returns the store's current walking order " +
      "instead — the order in which articles are picked up in that store, learned from check-offs and " +
      "hand corrections (`{ items, correctedAt }`). " +
      KIND_GLOSSARY,
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      kind,
      id: id.describe("Record id (see masterdata_list)."),
      walkOrder: z.boolean().optional().describe("supermarket only: return the walking order."),
    }),
    covers: [
      "GET /ingredients/manage/[id]",
      "GET /categories/manage/[id]",
      "GET /units/manage/[id]",
      "GET /tags/manage/[id]",
      "GET /supermarkets/manage/[id]",
      "GET /quantifiers/manage/[id]",
      "GET /supermarkets/manage/[id]/walk-order",
    ],
    run: ({ kind, id, walkOrder }) => {
      const r = ROUTES[kind];
      const params = { id: String(id) };
      if (walkOrder) {
        if (kind !== "supermarket") return Promise.resolve(badRequest("walkOrder is only for kind supermarket"));
        return callRoute(supermarketWalkOrder, {
          method: "GET",
          path: `/api/v1/supermarkets/manage/${id}/walk-order`,
          params,
        });
      }
      return callRoute(r.get, { method: "GET", path: `/api/v1/${r.plural}/manage/${id}`, params });
    },
  }),
  defineTool({
    name: "masterdata_impact",
    title: "Auswirkung von Löschen/Zusammenführen prüfen",
    description:
      "What deleting or merging the given records would affect: per id, `refs` (how many recipes, " +
      "shopping items, staples … reference it), `aliasCount` and, depending on the kind, the linked " +
      "recipes, articles, units or supermarkets. Call this before masterdata_delete or " +
      "masterdata_merge and tell the user what will change; records still in use usually need a " +
      "`replaceWith` (delete) or a merge into another record. " +
      KIND_GLOSSARY,
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      kind,
      ids: z.array(id).min(1).describe("Record ids to check."),
    }),
    covers: [
      "GET /ingredients/impact",
      "GET /categories/impact",
      "GET /units/impact",
      "GET /tags/impact",
      "GET /supermarkets/impact",
      "GET /quantifiers/impact",
    ],
    run: ({ kind, ids }) => {
      const r = ROUTES[kind];
      return callRoute(r.impact, {
        method: "GET",
        path: `/api/v1/${r.plural}/impact`,
        query: { ids: ids.join(",") },
      });
    },
  }),
  defineTool({
    name: "masterdata_create",
    title: "Stammdaten-Eintrag anlegen",
    description:
      "Create a master data record of one kind from `data`; names must be unique per kind (a duplicate " +
      "answers 409). Look for an existing record with masterdata_list first. Units can only be created " +
      "here, never implicitly. For a category, `quickCategoryName` alone creates one by name only (the " +
      "picker's quick create) instead of a full `data` body. " +
      DATA_SHAPES +
      " " +
      KIND_GLOSSARY,
    scope: "nomly:write",
    inputSchema: z.object({
      kind,
      data: data.optional(),
      quickCategoryName: z
        .string()
        .min(1)
        .optional()
        .describe("kind category only, instead of data: create a category with just this name."),
    }),
    covers: [
      "POST /ingredients/manage",
      "POST /categories/manage",
      "POST /units/manage",
      "POST /tags/manage",
      "POST /supermarkets/manage",
      "POST /quantifiers/manage",
      "POST /categories",
    ],
    run: ({ kind, data, quickCategoryName }) => {
      if (quickCategoryName !== undefined) {
        if (kind !== "category") return Promise.resolve(badRequest("quickCategoryName is only for kind category"));
        if (data !== undefined) return Promise.resolve(badRequest("give either data or quickCategoryName, not both"));
        return callRoute(categoryQuickCreate, {
          method: "POST",
          path: "/api/v1/categories",
          body: { name: quickCategoryName },
        });
      }
      if (data === undefined) return Promise.resolve(badRequest("data is required"));
      const r = ROUTES[kind];
      return callRoute(r.create, { method: "POST", path: `/api/v1/${r.plural}/manage`, body: data });
    },
  }),
  defineTool({
    name: "masterdata_update",
    title: "Stammdaten-Eintrag ändern",
    description:
      "Replace a master data record with `data`. This is a full replacement, not a patch: optional list " +
      "fields left out (aliases, conversions, orderedCategoryIds …) are reset to empty. Read the record " +
      "with masterdata_get first and send every field back with your changes. Changes show up live on " +
      "the shopping list. " +
      DATA_SHAPES,
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({ kind, id: id.describe("Record id."), data }),
    covers: [
      "PATCH /ingredients/manage/[id]",
      "PATCH /categories/manage/[id]",
      "PATCH /units/manage/[id]",
      "PATCH /tags/manage/[id]",
      "PATCH /supermarkets/manage/[id]",
      "PATCH /quantifiers/manage/[id]",
    ],
    run: ({ kind, id, data }) => {
      const r = ROUTES[kind];
      return callRoute(r.update, {
        method: "PATCH",
        path: `/api/v1/${r.plural}/manage/${id}`,
        params: { id: String(id) },
        body: data,
      });
    },
  }),
  defineTool({
    name: "masterdata_delete",
    title: "Stammdaten-Eintrag löschen",
    description:
      "Delete a master data record. If it is still in use, pass `replaceWith` (another record of the " +
      "same kind) so references are moved there; without it, a record in use may be refused. Check " +
      "masterdata_impact first and confirm with the user.",
    scope: "nomly:write",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      kind,
      id: id.describe("Record to delete."),
      replaceWith: id.optional().describe("Record of the same kind that takes over all references."),
    }),
    covers: [
      "DELETE /ingredients/manage/[id]",
      "DELETE /categories/manage/[id]",
      "DELETE /units/manage/[id]",
      "DELETE /tags/manage/[id]",
      "DELETE /supermarkets/manage/[id]",
      "DELETE /quantifiers/manage/[id]",
    ],
    run: ({ kind, id, replaceWith }) => {
      const r = ROUTES[kind];
      return callRoute(r.delete, {
        method: "DELETE",
        path: `/api/v1/${r.plural}/manage/${id}`,
        params: { id: String(id) },
        query: { replaceWith },
      });
    },
  }),
  defineTool({
    name: "masterdata_merge",
    title: "Stammdaten zusammenführen",
    description:
      "Merge duplicate records into one: every reference to a `loserIds` record moves to `winnerId`, " +
      "the losers' names and aliases become aliases of the winner where the kind has aliases, and the " +
      "losers are deleted. `replaceIds` (a subset of loserIds) marks losers that were plain mistakes " +
      "(e.g. typos): their references move too, but their names are NOT kept as aliases. Kinds: " +
      MERGE_KINDS.join(", ") +
      " (not quantifier). Check masterdata_impact first and confirm with the user.",
    scope: "nomly:write",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      kind: z.enum(MERGE_KINDS as [Kind, ...Kind[]]),
      winnerId: id.describe("The record that stays."),
      loserIds: z.array(id).min(1).describe("Records merged into the winner and then deleted."),
      replaceIds: z.array(id).optional().describe("Losers whose names are dropped instead of kept as aliases."),
    }),
    covers: [
      "POST /ingredients/merge",
      "POST /categories/merge",
      "POST /units/merge",
      "POST /tags/merge",
      "POST /supermarkets/merge",
    ],
    run: ({ kind, ...body }) => {
      const r = ROUTES[kind];
      if (!r.merge) return Promise.resolve(badRequest(`kind ${kind} cannot be merged`));
      return callRoute(r.merge, { method: "POST", path: `/api/v1/${r.plural}/merge`, body });
    },
  }),
  defineTool({
    name: "masterdata_bulk",
    title: "Stammdaten gesammelt ändern",
    description:
      "Apply one change to many records at once (up to 500 `ids`). Kinds and their `data` fields: " +
      "ingredient {patch: {defaultCategoryId?: number|null, dietaryClass?: 'vegan'|'vegetarian'|'meat'|null, " +
      "excludeFromShoppingList?: boolean, isEquipment?: boolean, defaultUnitId?: number|null, " +
      "defaultUnitDisplay?: string|null (unit alias spelling, only together with defaultUnitId), " +
      "addExcludedSupermarketIds?: number[], " +
      "removeExcludedSupermarketIds?: number[]}}; category {addToSupermarketIds?: number[], " +
      "removeFromSupermarketIds?: number[]} (puts the categories into / takes them out of those stores' " +
      "aisle order); supermarket {addCategoryIds?: number[], removeCategoryIds?: number[]}. At least " +
      "one change is required.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      kind: z.enum(BULK_KINDS as [Kind, ...Kind[]]),
      ids: z.array(id).min(1).max(500).describe("Records to change."),
      data: data.describe("The change for this kind; see the tool description."),
    }),
    covers: ["POST /ingredients/bulk", "POST /categories/bulk", "POST /supermarkets/bulk"],
    run: ({ kind, ids, data }) => {
      const r = ROUTES[kind];
      if (!r.bulk) return Promise.resolve(badRequest(`kind ${kind} has no bulk change`));
      return callRoute(r.bulk, { method: "POST", path: `/api/v1/${r.plural}/bulk`, body: { ...data, ids } });
    },
  }),
];
