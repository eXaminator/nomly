import { z } from "zod";

import { GET as searchRoute, POST as createRoute } from "@/app/api/v1/ingredients/route";
import { GET as aliasCollisionsRoute } from "@/app/api/v1/ingredients/alias-collisions/route";
import { GET as mergeProposalsRoute } from "@/app/api/v1/ingredients/merge-proposals/route";
import { GET as similarRoute } from "@/app/api/v1/ingredients/similar/route";
import { GET as usageRoute } from "@/app/api/v1/ingredients/usage/route";
import { GET as purchasesRoute } from "@/app/api/v1/ingredients/purchases/route";
import { POST as checkRoute } from "@/app/api/v1/ingredients/check/route";
import { POST as matchRoute } from "@/app/api/v1/ingredients/match/route";
import { POST as parseRoute } from "@/app/api/v1/ingredients/parse/route";
import { POST as reparseRoute } from "@/app/api/v1/ingredients/reparse/route";
import {
  DELETE as deleteConversionsRoute,
  POST as addConversionsRoute,
} from "@/app/api/v1/ingredients/bulk-conversions/route";
import { callRoute } from "../call-route";
import { defineTool } from "../tool";

const id = z.number().int().positive();
const range = z.tuple([z.number(), z.number()]);

function invalid(error: string) {
  return { status: 400, ok: false, data: { error } };
}

/**
 * Domain terms used across these descriptions: an "article" (Artikel/Zutat,
 * `ingredient` row) is a catalog entry like "Tomate"; it has aliases
 * (alternative spellings/plurals that resolve to it) and per-article unit
 * conversions. An "ingredient line" is a recipe's free-text line
 * ("2 EL Olivenöl, kaltgepresst") that the parser splits into amount, unit,
 * article and notes.
 */
export const ingredientTools = [
  defineTool({
    name: "ingredient_search",
    title: "Artikel suchen",
    description:
      "Type-ahead search over the article catalog (articles = Zutaten/Artikel, the catalog " +
      "entries recipes, plan and shopping list refer to, e.g. \"Tomate\"). Matches canonical " +
      "names and aliases (alternative spellings/plurals like \"Tomaten\"), case- and " +
      "diacritic-insensitive, substring match. Returns up to ~20 `{ ingredientId, name, " +
      "canonicalName? }` — `canonicalName` is set when the hit was an alias. Use this to find " +
      "an article id; an empty query returns nothing. For the full article records (category, " +
      "units, aliases, conversions) use the master-data tools.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      query: z.string().describe("Part of the article name or alias."),
    }),
    covers: ["GET /ingredients"],
    run: ({ query }) =>
      callRoute(searchRoute, { method: "GET", path: "/api/v1/ingredients", query: { q: query } }),
  }),
  defineTool({
    name: "ingredient_create",
    title: "Artikel schnell anlegen",
    description:
      "Quick-create an article by name only — or get the existing one: if the name (or an " +
      "alias) already exists, diacritic-insensitively, that article is returned instead of a " +
      "duplicate. Returns `{ id, name }`. Use this when you just need an article id for a " +
      "name. To create an article with category, default unit, aliases, dietary class, " +
      "equipment flag or conversions, use the master-data create (`masterdata_create` with " +
      "kind \"ingredient\") instead. Recipes and the shopping list also auto-create articles " +
      "from names, so this is rarely required beforehand.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({ name: z.string().min(1).describe("The article name, e.g. \"Kichererbsen\".") }),
    covers: ["POST /ingredients"],
    run: ({ name }) =>
      callRoute(createRoute, { method: "POST", path: "/api/v1/ingredients", body: { name } }),
  }),
  defineTool({
    name: "ingredient_parse",
    title: "Zutatenzeilen parsen",
    description:
      "Parse free-text ingredient lines into structured rows, exactly as the recipe importer " +
      "would — without saving anything. Each row has `quantity` (and `quantityLow` for ranges), " +
      "`unit` ({id,name} or null, `rawUnit` when unresolved), `quantifierId`/`quantifierName` " +
      "(an amount word like \"einige\", \"eine Prise\" that stands in for a number), `name`, " +
      "`ingredientId` (the matched article, null = would be created on save), " +
      "`canonicalIngredientName` (when matched via an alias), `notes`, `isOptional`, " +
      "`isAlternative` (an \"oder …\" alternative of the previous row), `fixedAmount` (no " +
      "quantity → does not scale with servings), `candidateMatches` (ranked other articles) and " +
      "`newNameProposals` (names for a new article). Useful before creating a recipe.\n" +
      "Modes: `text` (default) takes a pasted block in `text` — splits it into lines, pairs " +
      "two-column tables (amount | name) and recognises section headers (\"Für den Teig:\"); " +
      "returns `{ items, sections }`. `lines` takes clean individual lines in `lines` and " +
      "parses each one independently (no splitting/pairing); returns `{ results }`, parallel " +
      "to `lines`, each an array of rows (one line may expand into a primary plus alternatives).",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      mode: z.enum(["text", "lines"]).default("text"),
      text: z
        .string()
        .min(1)
        .max(20_000)
        .optional()
        .describe("mode=text: the pasted ingredient block (newline-separated)."),
      lines: z
        .array(z.string().min(1).max(500))
        .min(1)
        .max(200)
        .optional()
        .describe("mode=lines: individual ingredient lines."),
      forceFoldRanges: z
        .array(z.array(range))
        .optional()
        .describe(
          "mode=lines, rarely needed: parallel to `lines`, character ranges [start,end) of " +
            "alternatives to fold into the primary's note instead of emitting them as rows.",
        ),
      forceEmitRanges: z
        .array(z.array(range))
        .optional()
        .describe(
          "mode=lines, rarely needed: parallel to `lines`, ranges of folded alternatives " +
            "(see a row's `foldedAlternatives`) to emit as their own rows.",
        ),
    }),
    covers: ["POST /ingredients/parse", "POST /ingredients/reparse"],
    run: ({ mode, text, lines, forceFoldRanges, forceEmitRanges }) => {
      if (mode === "text") {
        if (text == null) return Promise.resolve(invalid("mode=text needs `text`"));
        return callRoute(parseRoute, {
          method: "POST",
          path: "/api/v1/ingredients/parse",
          body: { text },
        });
      }
      if (lines == null) return Promise.resolve(invalid("mode=lines needs `lines`"));
      return callRoute(reparseRoute, {
        method: "POST",
        path: "/api/v1/ingredients/reparse",
        body: { lines, forceFoldRanges, forceEmitRanges },
      });
    },
  }),
  defineTool({
    name: "ingredient_match",
    title: "Artikel zu einer Zeile finden",
    description:
      "Rank catalog articles for ONE ingredient line or name (e.g. \"2 rote Zwiebeln, fein " +
      "gewürfelt\"), using the same parser and ranking as the importer. Returns `{ matches, " +
      "newNameProposals }`: `matches` are up to five `{ ingredientId, canonicalName, " +
      "matchedName (the alias or name that hit), score, name, notes, isEquipment }`, best " +
      "first; `newNameProposals` suggest names for a new article when nothing matched. " +
      "Read-only. Use `ingredient_parse` for whole lists.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ text: z.string().min(1).max(500).describe("One ingredient line or name.") }),
    covers: ["POST /ingredients/match"],
    run: ({ text }) =>
      callRoute(matchRoute, { method: "POST", path: "/api/v1/ingredients/match", body: { text } }),
  }),
  defineTool({
    name: "ingredient_check",
    title: "Neue Artikelnamen prüfen",
    description:
      "Which of these article names are unknown, i.e. would be auto-created as new articles " +
      "when a recipe with them is saved? A name is known when it equals an article's name or " +
      "any alias (case-insensitive, exact — no fuzzy matching). Returns `{ newNames }` (deduped, " +
      "in input order). Read-only; handy before saving a recipe to decide whether new articles " +
      "need a category etc. (master-data tools).",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ names: z.array(z.string()).max(200) }),
    covers: ["POST /ingredients/check"],
    run: ({ names }) =>
      callRoute(checkRoute, { method: "POST", path: "/api/v1/ingredients/check", body: { names } }),
  }),
  defineTool({
    name: "ingredient_similar",
    title: "Ähnliche Artikel",
    description:
      "Articles likely to stand in for a given one (e.g. when it is not available in the " +
      "shop), best first. Signals: substitutions the household made before, recipe " +
      "alternatives (\"Räuchertofu oder Jackfruit\"), name similarity (German compounds: " +
      "\"Seidentofu\" ~ \"Räuchertofu\"), boosted by same category. Each item: `{ id, name, " +
      "categoryName, score, reasons, substitutionUses, alternativeRecipes }`. Get the id via " +
      "`ingredient_search`.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      id: id.describe("Article id."),
      limit: z.number().int().min(1).max(30).optional().describe("Max results (default 8)."),
    }),
    covers: ["GET /ingredients/similar"],
    run: ({ id, limit }) =>
      callRoute(similarRoute, {
        method: "GET",
        path: "/api/v1/ingredients/similar",
        query: { id, limit },
      }),
  }),
  defineTool({
    name: "ingredient_usage",
    title: "Wofür wird der Artikel gebraucht?",
    description:
      "\"Do we need <name> for anything else?\" Resolves a free-text article name and reports " +
      "the upcoming planned meals (today onward, within the planner's visible days) whose " +
      "recipes use it, and whether it is currently (unchecked) on the shopping list. Returns " +
      "`{ match: \"match\"|\"ambiguous\"|\"none\", ingredient, candidates (when ambiguous), " +
      "onShoppingList, upcomingMeals: [{ mealPlanId, date, recipeId, recipeTitle }] }`.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ name: z.string().trim().min(1).describe("Article name or alias.") }),
    covers: ["GET /ingredients/usage"],
    run: ({ name }) =>
      callRoute(usageRoute, {
        method: "GET",
        path: "/api/v1/ingredients/usage",
        query: { name },
      }),
  }),
  defineTool({
    name: "ingredient_purchases",
    title: "Kaufhistorie eines Artikels",
    description:
      "An article's buying history: every recorded purchase (a check-off on the shopping list), " +
      "newest first, with `gapDays` (days since the previous purchase day; same-day check-offs " +
      "count once), store, who checked it off and `sources` — why it was on the list: `meal` " +
      "(planned meal, with recipe title and meal date), `staple` (staple group) or `manual`; " +
      "empty = unknown (recorded before sources were). `stats` holds the cadence: purchase " +
      "count, last purchase and, from 3 purchase days on, average/min/max gap in days. " +
      "Returns `{ ingredient, stats, purchases }`.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ id: id.describe("Article id.") }),
    covers: ["GET /ingredients/purchases"],
    run: ({ id }) =>
      callRoute(purchasesRoute, {
        method: "GET",
        path: "/api/v1/ingredients/purchases",
        query: { id },
      }),
  }),
  defineTool({
    name: "ingredient_alias_collisions",
    title: "Alias-Kollisionen prüfen",
    description:
      "Which OTHER articles already use this name as their name or one of their aliases, " +
      "with the unit each would match with. Advisory: shared aliases are allowed and the unit " +
      "decides at match time (\"Knoblauch\" in Zehen vs. Knolle). Call before adding an alias " +
      "or renaming an article; pass `excludeId` = the article being edited. Returns " +
      "`{ collisions }`.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      name: z.string().min(1).describe("The name/alias to check."),
      excludeId: id.optional().describe("The article being edited, ignored in the result."),
    }),
    covers: ["GET /ingredients/alias-collisions"],
    run: ({ name, excludeId }) =>
      callRoute(aliasCollisionsRoute, {
        method: "GET",
        path: "/api/v1/ingredients/alias-collisions",
        query: { name, excludeId },
      }),
  }),
  defineTool({
    name: "ingredient_merge_proposals",
    title: "Artikel-Duplikate vorschlagen",
    description:
      "Clusters of articles that look like duplicates (similar names/aliases, plural forms, " +
      "e.g. \"Zwiebel\" / \"Zwiebeln\"). Each cluster: `{ id (not stable), items, " +
      "defaultWinnerId }` — the suggested survivor has the most aliases, then most recipe " +
      "references. Read-only; merge with the master-data merge tool.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /ingredients/merge-proposals"],
    run: () =>
      callRoute(mergeProposalsRoute, { method: "GET", path: "/api/v1/ingredients/merge-proposals" }),
  }),
  defineTool({
    name: "ingredient_conversions",
    title: "Umrechnungen für viele Artikel setzen/löschen",
    description:
      "Set or remove one per-article unit conversion on many articles at once. A conversion " +
      "edge means `1 fromUnit = factor × toUnit` for that article (e.g. `1 ml = 0.5 g` density, " +
      "`1 Packung = 4 Stangen`, `1 Glas = 100 g`); the shopping list uses them to sum amounts " +
      "in different units. `isContainer` marks the from-unit as a pack to buy whole " +
      "(totals are converted to it and rounded up). Only this exact from→to pair is touched; " +
      "other conversions of the articles stay. Unit ids come from the master-data tools, " +
      "article ids from `ingredient_search`.\n" +
      "action=set: needs `factor`; articles in `ids` get the edge; ones that already have it " +
      "are skipped unless `overwriteExisting` is true. Returns `{ addedIds, overwrittenIds, " +
      "skippedIds }`. action=delete: removes the edge from `ids`; returns `{ deletedIds }`.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      action: z.enum(["set", "delete"]),
      fromUnitId: id,
      toUnitId: id,
      ids: z.array(id).min(1).describe("Article ids."),
      factor: z.number().positive().optional().describe("action=set: 1 fromUnit = factor × toUnit."),
      isContainer: z.boolean().optional().describe("action=set: fromUnit is a pack bought whole."),
      overwriteExisting: z
        .boolean()
        .optional()
        .describe("action=set: update the factor where the edge exists already (default: skip)."),
    }),
    covers: ["POST /ingredients/bulk-conversions", "DELETE /ingredients/bulk-conversions"],
    run: ({ action, fromUnitId, toUnitId, ids, factor, isContainer, overwriteExisting }) => {
      if (fromUnitId === toUnitId) {
        return Promise.resolve(invalid("fromUnitId and toUnitId must differ"));
      }
      if (action === "delete") {
        return callRoute(deleteConversionsRoute, {
          method: "DELETE",
          path: "/api/v1/ingredients/bulk-conversions",
          body: { fromUnitId, toUnitId, ids },
        });
      }
      if (factor == null) return Promise.resolve(invalid("action=set needs `factor`"));
      return callRoute(addConversionsRoute, {
        method: "POST",
        path: "/api/v1/ingredients/bulk-conversions",
        body: {
          fromUnitId,
          toUnitId,
          factor,
          isContainer: isContainer ?? false,
          addIds: overwriteExisting ? [] : ids,
          overwriteIds: overwriteExisting ? ids : [],
        },
      });
    },
  }),
];
