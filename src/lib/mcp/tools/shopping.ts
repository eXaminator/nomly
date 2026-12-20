import { z } from "zod";

import {
  DELETE as clearAllRoute,
  GET as getShoppingRoute,
} from "@/app/api/v1/shopping/route";
import { POST as addItemRoute } from "@/app/api/v1/shopping/items/route";
import {
  DELETE as deleteItemRoute,
  PATCH as patchItemRoute,
} from "@/app/api/v1/shopping/items/[id]/route";
import {
  DELETE as deleteAmountRoute,
  PATCH as setAmountRoute,
  POST as addAmountRoute,
} from "@/app/api/v1/shopping/items/[id]/amount/route";
import {
  DELETE as deleteManualRoute,
  PATCH as setManualRoute,
} from "@/app/api/v1/shopping/items/[id]/manual/[amountId]/route";
import {
  DELETE as deleteSourceRoute,
  PATCH as setSourceRoute,
} from "@/app/api/v1/shopping/items/[id]/source/[sourceId]/route";
import { DELETE as deleteStapleSourceRoute } from "@/app/api/v1/shopping/items/[id]/staple-source/[sourceId]/route";
import { POST as replaceItemRoute } from "@/app/api/v1/shopping/items/[id]/replace/route";
import {
  DELETE as unskipItemRoute,
  POST as skipItemRoute,
} from "@/app/api/v1/shopping/items/[id]/skip/route";
import {
  DELETE as clearItemStockRoute,
  PUT as setItemStockRoute,
} from "@/app/api/v1/shopping/items/[id]/stock/route";
import { GET as summaryRoute } from "@/app/api/v1/shopping/summary/route";
import { GET as autocompleteRoute } from "@/app/api/v1/shopping/autocomplete/route";
import { GET as storeAvailabilityRoute } from "@/app/api/v1/shopping/store-availability/route";
import { GET as todayMealStatusRoute } from "@/app/api/v1/shopping/today-meal-status/route";
import { GET as previewDueSoonRoute } from "@/app/api/v1/shopping/preview-due-soon/route";
import { GET as previewStaplesRoute } from "@/app/api/v1/shopping/preview-staples/route";
import { POST as previewMealsRoute } from "@/app/api/v1/shopping/preview-meals/route";
import { POST as addDueSoonRoute } from "@/app/api/v1/shopping/add-due-soon/route";
import { POST as addMealsRoute } from "@/app/api/v1/shopping/add-meals/route";
import { POST as addStaplesRoute } from "@/app/api/v1/shopping/add-staples/route";
import { POST as clearRoute } from "@/app/api/v1/shopping/clear/route";
import { POST as stockBatchRoute } from "@/app/api/v1/shopping/stock/route";
import { POST as stockPreviewRoute } from "@/app/api/v1/shopping/stock/preview/route";
import {
  DELETE as unmarkUnavailableRoute,
  POST as markUnavailableRoute,
} from "@/app/api/v1/shopping/unavailable/route";
import { localDateIso } from "@/lib/shopping/local-date";
import { REPLACE_RECIPE_MODES, type ReplaceRecipeMode } from "@/lib/shopping/replace";
import { callRoute, type RouteResult } from "../call-route";
import { defineTool } from "../tool";

const quantity = z.number().positive().nullable().optional();
const unitId = z.number().int().positive().nullable().optional().describe("Unit id (see units).");
const note = z.string().nullable().optional();
const id = z.number().int().positive();
const itemId = id.describe("Shopping item id (from `shopping_list_get`).");
const supermarketId = id.describe("Supermarket (store) id — see the supermarkets in masterdata.");
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function badRequest(error: string): RouteResult {
  return { status: 400, ok: false, data: { error } };
}

const itemPath = (item: number, rest = "") => `/api/v1/shopping/items/${item}${rest}`;

/** One "Auf Lager" entry of a whole-list stock check. */
const stockEntry = z.object({
  itemId,
  quantity: z.number().nullable().describe("Amount in stock; null clears the item's stock."),
  unitId: id.nullable().describe("Unit of `quantity` (null for a unitless amount)."),
});

const STOCK_TERMS =
  '"Auf Lager" (stock) is what the household still has at home ("habe ich noch"): one amount ' +
  "per item, subtracted from the item's needed total in the matching unit dimension. When the " +
  "stock covers the whole demand, the item is removed from the list.";

export const shoppingTools = [
  defineTool({
    name: "shopping_list_get",
    title: "Einkaufsliste anzeigen",
    description:
      "The shared shopping list: every item with its article, amounts per unit, check state, " +
      "note, category and where it came from. Per item: `amounts` (net, after stock), " +
      "`requiredAmounts` (gross), `sources` (planned meals, each with a `sourceId`), " +
      "`stapleSources` (staple groups, each with a `sourceId`), `manualAmounts` (hand-added " +
      "amounts, each with an `id`), `stock` (Auf Lager), `unavailableSupermarketIds` and " +
      "`skippedAt` (store markers). Start here to get item ids for the other shopping tools.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /shopping"],
    run: () => callRoute(getShoppingRoute, { method: "GET", path: "/api/v1/shopping" }),
  }),
  defineTool({
    name: "shopping_summary",
    title: "Einkaufsliste: Herkunft",
    description:
      "What currently feeds the shopping list, grouped by origin: one entry per planned meal " +
      "(`mealPlanId`, date, recipe, item count) and one per staple group (`stapleGroupId`, " +
      "name, item count). Use these ids with `shopping_clear` to remove a meal's or a staple " +
      "group's contributions.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /shopping/summary"],
    run: () => callRoute(summaryRoute, { method: "GET", path: "/api/v1/shopping/summary" }),
  }),
  defineTool({
    name: "shopping_autocomplete",
    title: "Artikel für die Einkaufsliste suchen",
    description:
      "Search articles (and their aliases) by name, accent-insensitive, as the list's input " +
      "field does. Each hit has the article id and its default unit — pass the id as " +
      "`ingredientId` to `shopping_item_add`.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ query: z.string().min(1).describe("Part of the article name.") }),
    covers: ["GET /shopping/autocomplete"],
    run: ({ query }) =>
      callRoute(autocompleteRoute, {
        method: "GET",
        path: "/api/v1/shopping/autocomplete",
        query: { q: query },
      }),
  }),
  defineTool({
    name: "shopping_item_add",
    title: "Artikel auf die Einkaufsliste",
    description:
      "Put an article on the shopping list, merged with an existing entry for the same article. " +
      "Give either `ingredientId` (a known article) or `name` (matched against articles and " +
      "their aliases; creates a new article when nothing matches).",
    scope: "nomly:write",
    inputSchema: z.object({
      ingredientId: z.number().int().positive().optional(),
      name: z.string().min(1).max(120).optional(),
      quantity,
      unitId,
      note,
    }),
    covers: ["POST /shopping/items"],
    run: async ({ ingredientId, name, ...rest }) => {
      if ((ingredientId == null) === (name == null)) {
        return badRequest("give exactly one of ingredientId or name");
      }
      const body = ingredientId != null ? { ingredientId, ...rest } : { byName: name, ...rest };
      return callRoute(addItemRoute, { method: "POST", path: "/api/v1/shopping/items", body });
    },
  }),
  defineTool({
    name: "shopping_item_update",
    title: "Einkaufslisten-Eintrag ändern",
    description:
      "Check off / uncheck a shopping-list item or change its note. Checking off records a " +
      "purchase (feeds the learned store order and purchase cadence) unless `countAsPurchase` is false.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      id: z.number().int().positive().describe("Shopping item id."),
      checked: z.boolean().optional(),
      note,
      supermarketId: z
        .number()
        .int()
        .positive()
        .nullable()
        .optional()
        .describe("The store being shopped in, when checking off."),
      countAsPurchase: z.boolean().optional(),
    }),
    covers: ["PATCH /shopping/items/[id]"],
    run: ({ id, ...patch }) =>
      callRoute(patchItemRoute, {
        method: "PATCH",
        path: itemPath(id),
        params: { id: String(id) },
        body: patch,
      }),
  }),
  defineTool({
    name: "shopping_item_delete",
    title: "Eintrag von der Einkaufsliste löschen",
    description: "Remove one item from the shopping list entirely.",
    scope: "nomly:write",
    annotations: { destructiveHint: true, idempotentHint: true },
    inputSchema: z.object({ id: z.number().int().positive() }),
    covers: ["DELETE /shopping/items/[id]"],
    run: ({ id }) =>
      callRoute(deleteItemRoute, {
        method: "DELETE",
        path: itemPath(id),
        params: { id: String(id) },
      }),
  }),
  defineTool({
    name: "shopping_item_replace",
    title: "Artikel ersetzen",
    description:
      'Replace ("Ersetzen") a list item\'s article with another article (`newIngredientId`, ' +
      "e.g. from `shopping_autocomplete`). Per recipe the item came from (see the item's " +
      "`sources[].recipeId`), choose a `mode`: `once` = only on this list (default for " +
      "unlisted recipes), `replace` = also change the recipe's line to the new article, " +
      "`alternative` = add the new article to the recipe line as an alternative, `primary` = " +
      "make the new article the line's main ingredient and keep the old one as alternative, " +
      "`skip` = leave this recipe's contribution on the old article. `others` decides what " +
      "happens to contributions not tied to a recipe (manual amounts, staple groups): " +
      "`replace` (default) moves them, `keep` leaves them. Returns the new item id, whether " +
      "the old item was removed, and which recipes were edited.",
    scope: "nomly:write",
    inputSchema: z.object({
      id: itemId,
      newIngredientId: id.describe("The article to switch to."),
      recipes: z
        .array(
          z.object({
            recipeId: id,
            mode: z.enum(REPLACE_RECIPE_MODES as [ReplaceRecipeMode, ...ReplaceRecipeMode[]]),
          }),
        )
        .max(200)
        .optional(),
      others: z.enum(["replace", "keep"]).optional(),
    }),
    covers: ["POST /shopping/items/[id]/replace"],
    run: ({ id: item, ...body }) =>
      callRoute(replaceItemRoute, {
        method: "POST",
        path: itemPath(item, "/replace"),
        params: { id: String(item) },
        body,
      }),
  }),
  defineTool({
    name: "shopping_item_amounts",
    title: "Mengen eines Eintrags bearbeiten",
    description:
      "Edit the amounts of one shopping-list item. An item's total is the sum of its " +
      "contributions: `sources` (one per planned meal that put it on the list, id = " +
      "`sources[].sourceId`), `stapleSources` (one per staple group, id = " +
      "`stapleSources[].sourceId`) and `manualAmounts` (amounts added by hand, id = " +
      "`manualAmounts[].id`). Call `shopping_list_get` first for these ids. Actions:\n" +
      "- `set_total` (quantity, unitId): set the displayed total of that unit's dimension; " +
      "existing contributions are scaled proportionally (a fresh manual amount if none).\n" +
      "- `add_manual` (quantity, unitId): add another manual amount on top.\n" +
      "- `set_manual` (amountId, quantity): change one manual amount.\n" +
      "- `remove_manual` (amountId): delete one manual amount (`manualAmounts[].id`).\n" +
      "- `reset_line` (amountId): drop the manual override of an aggregated line " +
      "(`amounts[].manualAmountId`), so it falls back to the sum of its sources.\n" +
      "- `set_source` (sourceId, quantity): change one meal's contribution only.\n" +
      "- `remove_source` (sourceId): remove one meal's contribution.\n" +
      "- `remove_staple_source` (sourceId): remove one staple group's contribution.\n" +
      "Returns the updated item.",
    scope: "nomly:write",
    inputSchema: z.object({
      id: itemId,
      action: z.enum([
        "set_total",
        "add_manual",
        "set_manual",
        "remove_manual",
        "reset_line",
        "set_source",
        "remove_source",
        "remove_staple_source",
      ]),
      quantity: z
        .number()
        .nullable()
        .optional()
        .describe("For set_total, add_manual, set_manual, set_source. Null = no specific amount."),
      unitId: id
        .nullable()
        .optional()
        .describe("For set_total and add_manual (null = unitless)."),
      amountId: id.optional().describe("For set_manual, remove_manual, reset_line."),
      sourceId: id.optional().describe("For set_source, remove_source, remove_staple_source."),
    }),
    covers: [
      "PATCH /shopping/items/[id]/amount",
      "POST /shopping/items/[id]/amount",
      "DELETE /shopping/items/[id]/amount",
      "PATCH /shopping/items/[id]/manual/[amountId]",
      "DELETE /shopping/items/[id]/manual/[amountId]",
      "PATCH /shopping/items/[id]/source/[sourceId]",
      "DELETE /shopping/items/[id]/source/[sourceId]",
      "DELETE /shopping/items/[id]/staple-source/[sourceId]",
    ],
    run: async (a) => {
      const params = { id: String(a.id) };
      switch (a.action) {
        case "set_total":
        case "add_manual": {
          if (a.quantity === undefined || a.unitId === undefined) {
            return badRequest(`${a.action} needs quantity and unitId (each may be null)`);
          }
          const body = { quantity: a.quantity, unitId: a.unitId };
          return a.action === "set_total"
            ? callRoute(setAmountRoute, { method: "PATCH", path: itemPath(a.id, "/amount"), params, body })
            : callRoute(addAmountRoute, { method: "POST", path: itemPath(a.id, "/amount"), params, body });
        }
        case "set_manual":
        case "remove_manual":
        case "reset_line": {
          if (a.amountId == null) return badRequest(`${a.action} needs amountId`);
          if (a.action === "reset_line") {
            return callRoute(deleteAmountRoute, {
              method: "DELETE",
              path: itemPath(a.id, "/amount"),
              params,
              query: { amountId: a.amountId },
            });
          }
          const p = { ...params, amountId: String(a.amountId) };
          const path = itemPath(a.id, `/manual/${a.amountId}`);
          if (a.action === "remove_manual") {
            return callRoute(deleteManualRoute, { method: "DELETE", path, params: p });
          }
          if (a.quantity === undefined) return badRequest("set_manual needs quantity");
          return callRoute(setManualRoute, { method: "PATCH", path, params: p, body: { quantity: a.quantity } });
        }
        case "set_source":
        case "remove_source":
        case "remove_staple_source": {
          if (a.sourceId == null) return badRequest(`${a.action} needs sourceId`);
          const p = { ...params, sourceId: String(a.sourceId) };
          if (a.action === "remove_staple_source") {
            return callRoute(deleteStapleSourceRoute, {
              method: "DELETE",
              path: itemPath(a.id, `/staple-source/${a.sourceId}`),
              params: p,
            });
          }
          const path = itemPath(a.id, `/source/${a.sourceId}`);
          if (a.action === "remove_source") {
            return callRoute(deleteSourceRoute, { method: "DELETE", path, params: p });
          }
          if (a.quantity === undefined) return badRequest("set_source needs quantity");
          return callRoute(setSourceRoute, { method: "PATCH", path, params: p, body: { quantity: a.quantity } });
        }
      }
    },
  }),
  defineTool({
    name: "shopping_item_skip",
    title: "Gab es hier heute nicht",
    description:
      '"Gab es hier heute nicht": mark that a list item was out of stock at a supermarket ' +
      "today (`mark`), or lift that marker (`unmark`). The marker only hides the item in that " +
      "store's view for that day; the item stays on the list. For an article a store never " +
      "carries, use `shopping_unavailable` instead.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      id: itemId,
      action: z.enum(["mark", "unmark"]),
      supermarketId,
      on: z
        .string()
        .regex(ISO_DATE)
        .optional()
        .describe("For mark: the day (YYYY-MM-DD) it was missing. Default: today (server date)."),
    }),
    covers: ["POST /shopping/items/[id]/skip", "DELETE /shopping/items/[id]/skip"],
    run: (a) =>
      a.action === "mark"
        ? callRoute(skipItemRoute, {
            method: "POST",
            path: itemPath(a.id, "/skip"),
            params: { id: String(a.id) },
            body: { supermarketId: a.supermarketId, on: a.on ?? localDateIso() },
          })
        : callRoute(unskipItemRoute, {
            method: "DELETE",
            path: itemPath(a.id, "/skip"),
            params: { id: String(a.id) },
            query: { supermarketId: a.supermarketId },
          }),
  }),
  defineTool({
    name: "shopping_item_stock",
    title: "Auf Lager setzen",
    description:
      `Set or clear the "Auf Lager" amount of one list item. ${STOCK_TERMS} ` +
      "`set` needs quantity and unitId; `clear` removes the stock line. For many items at " +
      "once use `shopping_stock_check`.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      id: itemId,
      action: z.enum(["set", "clear"]),
      quantity: z.number().nullable().optional().describe("For set: amount in stock."),
      unitId: id.nullable().optional().describe("For set: unit of the amount (null = unitless)."),
    }),
    covers: ["PUT /shopping/items/[id]/stock", "DELETE /shopping/items/[id]/stock"],
    run: (a) => {
      const params = { id: String(a.id) };
      const path = itemPath(a.id, "/stock");
      if (a.action === "clear") return callRoute(clearItemStockRoute, { method: "DELETE", path, params });
      if (a.quantity === undefined || a.unitId === undefined) {
        return Promise.resolve(badRequest("set needs quantity and unitId (each may be null)"));
      }
      return callRoute(setItemStockRoute, {
        method: "PUT",
        path,
        params,
        body: { quantity: a.quantity, unitId: a.unitId },
      });
    },
  }),
  defineTool({
    name: "shopping_stock_check_preview",
    title: "Lagerbestand prüfen (Vorschau)",
    description:
      `Dry run of a whole-list stock check: ${STOCK_TERMS} Returns the ids of the items the ` +
      "given stock amounts would fully cover (and that `shopping_stock_check` would therefore " +
      "remove). Writes nothing.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ entries: z.array(stockEntry).max(2000) }),
    covers: ["POST /shopping/stock/preview"],
    run: (body) =>
      callRoute(stockPreviewRoute, { method: "POST", path: "/api/v1/shopping/stock/preview", body }),
  }),
  defineTool({
    name: "shopping_stock_check",
    title: "Lagerbestand übernehmen",
    description:
      `Apply a whole-list stock check in one go: ${STOCK_TERMS} Per entry: a quantity sets ` +
      "the item's stock, a null quantity clears it, `remove: true` deletes the item from the " +
      "list. Afterwards every fully covered item is removed. Returns the refreshed list.",
    scope: "nomly:write",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      entries: z
        .array(
          stockEntry.extend({
            remove: z.boolean().optional().describe("Delete the item instead of setting stock."),
          }),
        )
        .max(2000),
    }),
    covers: ["POST /shopping/stock"],
    run: (body) => callRoute(stockBatchRoute, { method: "POST", path: "/api/v1/shopping/stock", body }),
  }),
  defineTool({
    name: "shopping_unavailable",
    title: "Gibt es in diesem Markt nicht",
    description:
      "Mark an article as never available at a supermarket (`mark`), or undo that (`unmark`). " +
      "Unavailable articles are hidden in that store's view of the list and do not count for " +
      "its store availability. Applies to the article everywhere, not just to one list item " +
      "(the item's article id is `refId` in `shopping_list_get`). For \"sold out today\" use " +
      "`shopping_item_skip`.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      action: z.enum(["mark", "unmark"]),
      ingredientId: id.describe("Article id."),
      supermarketId,
    }),
    covers: ["POST /shopping/unavailable", "DELETE /shopping/unavailable"],
    run: ({ action, ingredientId, supermarketId: store }) => {
      const target = { kind: "ingredient" as const, id: ingredientId, supermarketId: store };
      return action === "mark"
        ? callRoute(markUnavailableRoute, { method: "POST", path: "/api/v1/shopping/unavailable", body: target })
        : callRoute(unmarkUnavailableRoute, {
            method: "DELETE",
            path: "/api/v1/shopping/unavailable",
            query: target,
          });
    },
  }),
  defineTool({
    name: "shopping_store_availability",
    title: "Was gibt es in welchem Markt",
    description:
      "Per supermarket, how many still-needed (unchecked) list items it carries — the same " +
      "visibility rules as the list's store filter (the store's categories, articles marked " +
      "unavailable there, today's skip markers). Useful to decide which store is worth a visit.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /shopping/store-availability"],
    run: () =>
      callRoute(storeAvailabilityRoute, { method: "GET", path: "/api/v1/shopping/store-availability" }),
  }),
  defineTool({
    name: "shopping_today_meal_status",
    title: "Einkauf für heutige Mahlzeiten",
    description:
      "What still needs buying for today's planned meals: `needsShopping`, and per meal the " +
      "unchecked items and the supermarkets that carry them.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /shopping/today-meal-status"],
    run: () =>
      callRoute(todayMealStatusRoute, { method: "GET", path: "/api/v1/shopping/today-meal-status" }),
  }),
  defineTool({
    name: "shopping_add_preview",
    title: "Vorschau: was auf die Liste käme",
    description:
      "Preview the candidates before `shopping_add_from`; writes nothing. `source`:\n" +
      "- `meals` (start, length): planned meals in the date range with their ingredient lines " +
      "(`mealPlanId`, `recipeIngredientId`, scaled qty, optional/alternative flags, " +
      "`alreadyOnList`). Optional lines and alternatives are normally left out by the user.\n" +
      '- `staples`: every staple group ("Standards", recurring article lists such as ' +
      '"Grundbedarf") with its items (`stapleGroupItemId`, preset amount, `alreadyOnList`). ' +
      "Each item has a `cadence` (`status`: `due` within the planner's visible days or " +
      "overdue, `later`, or `unknown` = fewer than 3 purchase days; plus last purchase and " +
      "average gap). For groups with `filterByCadence` the user is offered only `due` and " +
      "`unknown` items by default.\n" +
      "- `due-soon`: articles whose predicted next purchase falls within the planner's visible " +
      "days or is overdue, based on the recorded purchase cadence (average interval between " +
      "past check-offs; needs at least 3 purchases).",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      source: z.enum(["meals", "staples", "due-soon"]),
      start: z.string().regex(ISO_DATE).optional().describe("For meals: first day (YYYY-MM-DD)."),
      length: z.number().int().min(1).max(60).optional().describe("For meals: number of days."),
    }),
    covers: [
      "POST /shopping/preview-meals",
      "GET /shopping/preview-staples",
      "GET /shopping/preview-due-soon",
    ],
    run: async (a) => {
      if (a.source === "staples") {
        return callRoute(previewStaplesRoute, { method: "GET", path: "/api/v1/shopping/preview-staples" });
      }
      if (a.source === "due-soon") {
        return callRoute(previewDueSoonRoute, { method: "GET", path: "/api/v1/shopping/preview-due-soon" });
      }
      if (a.start == null || a.length == null) return badRequest("meals needs start and length");
      return callRoute(previewMealsRoute, {
        method: "POST",
        path: "/api/v1/shopping/preview-meals",
        body: { start: a.start, length: a.length },
      });
    },
  }),
  defineTool({
    name: "shopping_add_from",
    title: "Mahlzeiten, Standards oder Fälliges auf die Liste",
    description:
      "Put a selection on the shopping list, merged with existing entries (each contribution " +
      "stays traceable as a source). Get the ids from `shopping_add_preview`. `source`:\n" +
      "- `meals` (meals): per planned meal (`mealPlanId`) the recipe ingredient lines to add " +
      "(`recipeIngredientId`, optional `quantity` override in the line's unit; default = the " +
      "scaled recipe amount).\n" +
      "- `staples` (staples): per staple group (`stapleGroupId`) the items to add " +
      "(`stapleGroupItemId`, optional `quantity` override in the item's unit).\n" +
      "- `due-soon` (ingredientIds): articles predicted to be due soon.",
    scope: "nomly:write",
    inputSchema: z.object({
      source: z.enum(["meals", "staples", "due-soon"]),
      meals: z
        .array(
          z.object({
            mealPlanId: id,
            ingredients: z
              .array(z.object({ recipeIngredientId: id, quantity: z.number().nullable().optional() }))
              .min(1),
          }),
        )
        .min(1)
        .optional()
        .describe("For source=meals."),
      staples: z
        .array(
          z.object({
            stapleGroupId: id,
            items: z
              .array(z.object({ stapleGroupItemId: id, quantity: z.number().nullable().optional() }))
              .min(1),
          }),
        )
        .min(1)
        .optional()
        .describe("For source=staples."),
      ingredientIds: z.array(id).min(1).optional().describe("For source=due-soon: article ids."),
    }),
    covers: ["POST /shopping/add-meals", "POST /shopping/add-staples", "POST /shopping/add-due-soon"],
    run: async (a) => {
      if (a.source === "meals") {
        if (!a.meals) return badRequest("source meals needs meals");
        return callRoute(addMealsRoute, {
          method: "POST",
          path: "/api/v1/shopping/add-meals",
          body: { selection: a.meals },
        });
      }
      if (a.source === "staples") {
        if (!a.staples) return badRequest("source staples needs staples");
        return callRoute(addStaplesRoute, {
          method: "POST",
          path: "/api/v1/shopping/add-staples",
          body: { selection: a.staples },
        });
      }
      if (!a.ingredientIds) return badRequest("source due-soon needs ingredientIds");
      return callRoute(addDueSoonRoute, {
        method: "POST",
        path: "/api/v1/shopping/add-due-soon",
        body: { ingredientIds: a.ingredientIds },
      });
    },
  }),
  defineTool({
    name: "shopping_clear",
    title: "Einkaufsliste leeren",
    description:
      "Empty the shopping list. `mode`:\n" +
      "- `all`: delete every item on the list.\n" +
      "- `selective` (mealPlanIds, stapleGroupIds): subtract only the contributions of these " +
      "planned meals and/or staple groups (ids from `shopping_summary`); items left with " +
      "nothing else (no other source, manual amount or note) disappear. The meals stay planned.",
    scope: "nomly:write",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      mode: z.enum(["all", "selective"]),
      mealPlanIds: z.array(id).optional().describe("For selective."),
      stapleGroupIds: z.array(id).optional().describe("For selective."),
    }),
    covers: ["DELETE /shopping", "POST /shopping/clear"],
    run: async (a) => {
      if (a.mode === "all") {
        return callRoute(clearAllRoute, { method: "DELETE", path: "/api/v1/shopping" });
      }
      if (!a.mealPlanIds?.length && !a.stapleGroupIds?.length) {
        return badRequest("selective needs mealPlanIds and/or stapleGroupIds");
      }
      return callRoute(clearRoute, {
        method: "POST",
        path: "/api/v1/shopping/clear",
        body: { mealPlanIds: a.mealPlanIds ?? [], stapleGroupIds: a.stapleGroupIds ?? [] },
      });
    },
  }),
];
