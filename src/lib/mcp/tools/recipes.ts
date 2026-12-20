import { z } from "zod";

import { GET as listRecipesRoute, POST as createRecipeRoute } from "@/app/api/v1/recipes/route";
import {
  DELETE as deleteRecipeRoute,
  GET as getRecipeRoute,
  PATCH as updateRecipeRoute,
} from "@/app/api/v1/recipes/[id]/route";
import { PATCH as favoriteRoute } from "@/app/api/v1/recipes/[id]/favorite/route";
import { PATCH as needsUpdateRoute } from "@/app/api/v1/recipes/[id]/needs-update/route";
import { POST as importUrlRoute } from "@/app/api/v1/recipes/import-url/route";
import {
  DELETE as clearImportFailuresRoute,
  GET as listImportFailuresRoute,
} from "@/app/api/v1/recipes/import-failures/route";
import {
  DELETE as deleteImportFailureRoute,
  GET as getImportFailureRoute,
} from "@/app/api/v1/recipes/import-failures/[id]/route";
import { POST as reparseScanRoute } from "@/app/api/v1/recipes/reparse-scan/route";
import {
  POST as reparseApplyRoute,
  reparseApplySchema,
} from "@/app/api/v1/recipes/reparse-apply/route";
import {
  DELETE as unmuteAllRoute,
  GET as listMutesRoute,
  POST as muteRoute,
} from "@/app/api/v1/recipes/reparse-mutes/route";
import { DELETE as unmuteRoute } from "@/app/api/v1/recipes/reparse-mutes/[id]/route";
import { currentPrincipal } from "@/lib/auth/principal";
import { MAX_REMINDER_DAYS_BEFORE } from "@/lib/reminders/format";
import { RECIPE_SORT_KEYS } from "@/lib/recipes/sort";
import { newIngredientDefaultsSchema } from "@/lib/stammdaten/ingredient/schema";
import { callRoute, type RouteResult } from "../call-route";
import { defineTool } from "../tool";

const tagList = z.array(z.string().min(1)).optional();
const recipeId = z.number().int().positive().describe("Recipe id (see recipes_search).");

function invalid(error: string): RouteResult {
  return { status: 400, ok: false, data: { error } };
}

// ---------------------------------------------------------------------------
// Recipe body (POST /recipes, PATCH /recipes/[id]) — mirrors
// `recipeInputSchema` in src/lib/recipes/validate.ts. Row fields the editor
// always sends get the editor's defaults here, so a model can leave them out;
// the route validates the final body again.

const ingredientLine = z.object({
  ingredientName: z
    .string()
    .min(1)
    .describe(
      "The ingredient as written in the recipe (\"Zwiebel\", \"Mehl Type 405\"). Without " +
        "`ingredientId` it is matched against articles and their aliases; a new article is " +
        "created when nothing matches.",
    ),
  ingredientId: z
    .number()
    .int()
    .positive()
    .nullable()
    .default(null)
    .describe("Link to a known article (see ingredient_search / ingredient_parse). Null: match by name."),
  addAsAlias: z
    .boolean()
    .default(false)
    .describe("With ingredientId: store ingredientName as a new alias of that article."),
  unassigned: z
    .boolean()
    .default(false)
    .describe(
      "Free text that is no article at all (e.g. \"Wasser nach Bedarf\" you never buy). " +
        "Never reaches the shopping list. Must not carry an ingredientId.",
    ),
  quantity: z
    .number()
    .nullable()
    .default(null)
    .describe("Amount (the upper bound of a range). Null: no amount (\"Salz\")."),
  quantityLow: z
    .number()
    .nullable()
    .default(null)
    .describe("Lower bound of a range (\"2–3\" → quantityLow 2, quantity 3)."),
  quantifierId: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .describe(
      "An amount word (\"einige\", \"eine Prise\"; masterdata kind quantifier) instead of a " +
        "number. Then quantity and quantityLow must be null.",
    ),
  displayQuantifier: z
    .string()
    .nullable()
    .default(null)
    .describe("The source spelling of the quantifier word, if it differs from its name."),
  unitId: z
    .number()
    .int()
    .positive()
    .nullable()
    .default(null)
    .describe("Unit id (masterdata kind unit). Null: no unit."),
  displayUnit: z
    .string()
    .nullable()
    .default(null)
    .describe("Spelling of the unit to show (an alias like \"Tasse\"). Null: the unit's name."),
  notes: z.string().nullable().default(null).describe("Remark shown after the name (\"fein gehackt\")."),
  isOptional: z.boolean().default(false),
  fixedAmount: z
    .boolean()
    .default(false)
    .describe("The amount does not scale when a meal is planned for more or fewer servings."),
  rawLine: z
    .string()
    .nullable()
    .default(null)
    .describe("The original text line this row was parsed from (keeps the row re-parseable)."),
  isAlternative: z
    .boolean()
    .default(false)
    .describe("This row is an alternative (\"oder …\") to the previous non-alternative row of the section."),
  needsUpdate: z
    .boolean()
    .default(false)
    .describe("Part of the recipe's \"needs update\" reminder; keep what recipe_get returned."),
});

const section = z.object({
  title: z
    .string()
    .nullable()
    .default(null)
    .describe("Section heading (\"Für den Teig\"). Null for a recipe with a single, untitled section."),
  instructions: z
    .string()
    .default("")
    .describe("The section's preparation steps as text, one step per line/paragraph (German)."),
  ingredients: z.array(ingredientLine).default([]),
});

const reminder = z.object({
  daysBefore: z
    .number()
    .int()
    .min(0)
    .max(MAX_REMINDER_DAYS_BEFORE)
    .describe("0 = on the day of the planned meal, n = n days before."),
  hour: z.number().int().min(0).max(23).describe("Local hour the reminder is due."),
  text: z.string().trim().min(1).describe("Reminder text (\"Kichererbsen einweichen\")."),
});

const RECIPE_BODY_HELP =
  "Body: `sections` (at least one) each have an optional `title`, `instructions` (the steps " +
  "as text) and `ingredients` rows. A row needs `ingredientName`; everything else is " +
  "optional: `quantity` (+ `quantityLow` for a range) or `quantifierId`, `unitId` (+ " +
  "`displayUnit`), `notes`, `isOptional`, `fixedAmount`, `isAlternative`, `ingredientId`, " +
  "`unassigned`, `rawLine`. Easiest way to build rows: run ingredient_parse on the ingredient " +
  "lines and map each parsed row: name→ingredientName, ingredientId, quantity, quantityLow, " +
  "quantifierId (then quantity null), unit.id→unitId, unit.name→displayUnit, notes, " +
  "isOptional, isAlternative, fixedAmount, rawText→rawLine. Ids of units, quantifiers and " +
  "categories: masterdata_list. `tags` are tag names (new ones are created). " +
  "`photoPath` is a path returned by photo_upload (\"photos/<uuid>.webp\"); alternatively " +
  "`photoUrl` makes the server download the image. `reminders` are advance reminders " +
  "relative to a planned meal. `newIngredientDefaults` sets category/diet/etc. for articles " +
  "this save creates (matched by name).";

const recipeBodyShape = {
  title: z.string().min(1),
  description: z.string().nullable().describe("Short teaser text."),
  servings: z.number().int().positive().describe("Number of servings the amounts are for."),
  prepTimeMin: z.number().int().nonnegative().nullable().describe("Preparation time in minutes."),
  cookTimeMin: z.number().int().nonnegative().nullable().describe("Cooking/baking time in minutes."),
  sourceUrl: z.string().nullable().describe("Web page the recipe comes from."),
  photoPath: z.string().nullable().describe("\"photos/<uuid>.webp\" from photo_upload; null: no photo."),
  photoUrl: z
    .string()
    .nullable()
    .optional()
    .describe("Image URL to download and use as photo instead of photoPath."),
  tags: z.array(z.string()).describe("Tag names."),
  sections: z.array(section).min(1),
  reminders: z.array(reminder).optional(),
  newIngredientDefaults: z
    .array(newIngredientDefaultsSchema)
    .optional()
    .describe(
      "Per new article name: defaultCategoryId, dietaryClass (vegan|vegetarian|meat|null), " +
        "excludeFromShoppingList, isEquipment (+ optional aliases, defaultUnitId, conversions).",
    ),
};

// Create: optional top-level fields default to "empty".
const createShape = {
  ...recipeBodyShape,
  description: recipeBodyShape.description.default(null),
  prepTimeMin: recipeBodyShape.prepTimeMin.default(null),
  cookTimeMin: recipeBodyShape.cookTimeMin.default(null),
  sourceUrl: recipeBodyShape.sourceUrl.default(null),
  photoPath: recipeBodyShape.photoPath.default(null),
  tags: recipeBodyShape.tags.default([]),
  importedFromUrl: z
    .string()
    .nullable()
    .optional()
    .describe("The URL given to recipe_import_url, when saving an imported draft (clears it from the failed imports)."),
};

export const recipeTools = [
  defineTool({
    name: "recipes_search",
    title: "Rezepte suchen",
    description:
      "Search nomly's recipe collection. All filters are optional and combine (AND). " +
      "Returns a compact list (id, title, tags, servings, diet) by default; set `details` for " +
      "descriptions and times. Use `recipe_get` with an id for ingredients and steps.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      query: z.string().optional().describe("Full-text search over title, ingredients and tags."),
      mustTags: tagList.describe("Only recipes carrying all of these tags."),
      notTags: tagList.describe("Exclude recipes carrying any of these tags."),
      diet: z.enum(["vegetarian", "vegan"]).optional(),
      needsUpdate: z.boolean().optional().describe("Only recipes flagged as needing an update."),
      favoritesOnly: z.boolean().optional().describe("Only the acting user's favorites."),
      sort: z
        .string()
        .regex(new RegExp(`^(${RECIPE_SORT_KEYS.join("|")}):(asc|desc)$`))
        .optional()
        .describe(`Order as "<key>:<asc|desc>", key one of ${RECIPE_SORT_KEYS.join(", ")}. Default: name ascending (relevance first when searching).`),
      details: z.boolean().optional().describe("Include description and prep/cook times."),
    }),
    covers: ["GET /recipes"],
    run: (a) =>
      callRoute(listRecipesRoute, {
        method: "GET",
        path: "/api/v1/recipes",
        query: {
          q: a.query,
          must: a.mustTags?.join(","),
          not: a.notTags?.join(","),
          diet: a.diet,
          update: a.needsUpdate ? "1" : undefined,
          fav: a.favoritesOnly ? currentPrincipal()?.userId : undefined,
          sort: a.sort,
          fields: a.details ? undefined : "light",
        },
      }),
  }),
  defineTool({
    name: "recipe_get",
    title: "Rezept anzeigen",
    description:
      "One recipe with everything: ingredients (grouped into sections, with alternatives), " +
      "steps, tags, servings, times, source and whether it is the acting user's favorite.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      id: z.number().int().positive(),
      mealPlanId: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("A planned meal of this recipe: also returns which ingredient rows it put on the shopping list."),
    }),
    covers: ["GET /recipes/[id]"],
    run: (a) =>
      callRoute(getRecipeRoute, {
        method: "GET",
        path: `/api/v1/recipes/${a.id}`,
        params: { id: String(a.id) },
        query: { meal: a.mealPlanId },
      }),
  }),
  defineTool({
    name: "recipe_create",
    title: "Rezept anlegen",
    description:
      "Create a new recipe. Returns `{ id }`. Ingredient rows are linked to articles " +
      "(Zutaten) by id or name; unknown names become new articles. " +
      RECIPE_BODY_HELP +
      " To save a draft from recipe_import_url, map its sections the same way and pass " +
      "`importedFromUrl`.",
    scope: "nomly:write",
    inputSchema: z.object(createShape),
    covers: ["POST /recipes"],
    run: (body) =>
      callRoute(createRecipeRoute, { method: "POST", path: "/api/v1/recipes", body }),
  }),
  defineTool({
    name: "recipe_update",
    title: "Rezept bearbeiten",
    description:
      "Replace a recipe's content as a whole, like saving the recipe editor: every field and " +
      "every section/ingredient row is overwritten with what you send, so call recipe_get " +
      "first and send everything back, changed where needed. Rows map from recipe_get as: " +
      "ingredientName, ingredientId, unassigned = (ingredientId == null), quantity, " +
      "quantityLow, quantifierId, displayQuantifier = quantifierSource, unitId, displayUnit = " +
      "unitName, notes, isOptional, fixedAmount, rawLine, isAlternative = (alternativeForId " +
      "!= null), needsUpdate. Omitting `reminders` keeps the stored ones ([] clears them). " +
      "Favorite and needs-update flags are set with recipe_flags. " +
      RECIPE_BODY_HELP,
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({ id: recipeId, ...recipeBodyShape }),
    covers: ["PATCH /recipes/[id]"],
    run: ({ id, ...body }) =>
      callRoute(updateRecipeRoute, {
        method: "PATCH",
        path: `/api/v1/recipes/${id}`,
        params: { id: String(id) },
        body,
      }),
  }),
  defineTool({
    name: "recipe_delete",
    title: "Rezept löschen",
    description:
      "Delete a recipe for good (sections, ingredient rows, favorites, reminders). Not possible " +
      "while the recipe is still in the meal plan: remove those meals first.",
    scope: "nomly:write",
    annotations: { destructiveHint: true, idempotentHint: true },
    inputSchema: z.object({ id: recipeId }),
    covers: ["DELETE /recipes/[id]"],
    run: ({ id }) =>
      callRoute(deleteRecipeRoute, {
        method: "DELETE",
        path: `/api/v1/recipes/${id}`,
        params: { id: String(id) },
      }),
  }),
  defineTool({
    name: "recipe_flags",
    title: "Rezept markieren",
    description:
      "Set or clear one flag on a recipe without touching its content. " +
      "`flag: \"favorite\"` — the acting user's personal favorite (per user). " +
      "`flag: \"needsUpdate\"` — the shared \"needs update\" reminder (Überarbeiten), meaning " +
      "the recipe should be edited later; with `value: true` an optional `note` (reason, " +
      "appended to an existing one) and `recipeIngredientIds` (recipe_get row ids the problem " +
      "concerns) can be given. `value: false` clears the flag.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      id: recipeId,
      flag: z.enum(["favorite", "needsUpdate"]),
      value: z.boolean(),
      note: z.string().max(1000).nullable().optional().describe("needsUpdate only: the reason."),
      recipeIngredientIds: z
        .array(z.number().int().positive())
        .max(200)
        .optional()
        .describe("needsUpdate only: ingredient row ids (sections[].ingredients[].id) to mark."),
    }),
    covers: ["PATCH /recipes/[id]/favorite", "PATCH /recipes/[id]/needs-update"],
    run: ({ id, flag, value, note, recipeIngredientIds }) => {
      const params = { id: String(id) };
      if (flag === "favorite") {
        if (note != null || recipeIngredientIds != null) {
          return Promise.resolve(invalid("note and recipeIngredientIds only apply to flag needsUpdate"));
        }
        return callRoute(favoriteRoute, {
          method: "PATCH",
          path: `/api/v1/recipes/${id}/favorite`,
          params,
          body: { favorite: value },
        });
      }
      return callRoute(needsUpdateRoute, {
        method: "PATCH",
        path: `/api/v1/recipes/${id}/needs-update`,
        params,
        body: { needsUpdate: value, note, recipeIngredientIds },
      });
    },
  }),
  defineTool({
    name: "recipe_import_url",
    title: "Rezept aus URL importieren",
    description:
      "Fetch a recipe web page and parse it into a recipe draft — it is NOT saved. The draft " +
      "has title, description, servings, times, sourceUrl, tags, photoPath (the page's image, " +
      "already stored) and sections whose ingredient rows are parsed like ingredient_parse " +
      "does (name, ingredientId or null for a new article, quantity, quantityLow, " +
      "quantifierId, unit {id,name}, notes, isOptional, isAlternative, fixedAmount, rawText, " +
      "candidateMatches). Review it, then save it with recipe_create (map rows as described " +
      "there, pass `importedFromUrl` = this url). A failed import is recorded in the failed " +
      "imports list (recipe_import_failures).",
    scope: "nomly:write",
    annotations: { openWorldHint: true },
    inputSchema: z.object({ url: z.string().url().describe("The recipe page (http/https).") }),
    covers: ["POST /recipes/import-url"],
    run: ({ url }) =>
      callRoute(importUrlRoute, { method: "POST", path: "/api/v1/recipes/import-url", body: { url } }),
  }),
  defineTool({
    name: "recipe_import_failures",
    title: "Fehlgeschlagene Rezept-Importe",
    description:
      "The list of URLs whose recipe import failed (to retry or enter by hand), most recent " +
      "first, with error code, message and attempt count. `action: \"list\"` returns all; " +
      "`action: \"get\"` one entry by `id`. Entries disappear when a recipe from that URL is " +
      "saved; remove them with recipe_import_failures_remove.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      action: z.enum(["list", "get"]).default("list"),
      id: z.number().int().positive().optional().describe("action get: the entry id."),
    }),
    covers: ["GET /recipes/import-failures", "GET /recipes/import-failures/[id]"],
    run: ({ action, id }) => {
      if (action === "list") {
        return callRoute(listImportFailuresRoute, {
          method: "GET",
          path: "/api/v1/recipes/import-failures",
        });
      }
      if (id == null) return Promise.resolve(invalid("action get needs `id`"));
      return callRoute(getImportFailureRoute, {
        method: "GET",
        path: `/api/v1/recipes/import-failures/${id}`,
        params: { id: String(id) },
      });
    },
  }),
  defineTool({
    name: "recipe_import_failures_remove",
    title: "Fehlgeschlagene Importe entfernen",
    description:
      "Remove entries from the failed recipe imports list (see recipe_import_failures). " +
      "`action: \"delete\"` removes the entry `id`; `action: \"clear\"` empties the whole list.",
    scope: "nomly:write",
    annotations: { destructiveHint: true, idempotentHint: true },
    inputSchema: z.object({
      action: z.enum(["delete", "clear"]),
      id: z.number().int().positive().optional().describe("action delete: the entry id."),
    }),
    covers: ["DELETE /recipes/import-failures", "DELETE /recipes/import-failures/[id]"],
    run: ({ action, id }) => {
      if (action === "clear") {
        if (id != null) return Promise.resolve(invalid("action clear takes no `id`"));
        return callRoute(clearImportFailuresRoute, {
          method: "DELETE",
          path: "/api/v1/recipes/import-failures",
        });
      }
      if (id == null) return Promise.resolve(invalid("action delete needs `id`"));
      return callRoute(deleteImportFailureRoute, {
        method: "DELETE",
        path: `/api/v1/recipes/import-failures/${id}`,
        params: { id: String(id) },
      });
    },
  }),
  defineTool({
    name: "recipe_reparse_scan",
    title: "Rezepte neu parsen: prüfen",
    description:
      "Bulk re-parse (\"Alle Rezepte neu parsen\"): the ingredient parser improves over time, " +
      "so stored rows can differ from what their original text line (rawLine) parses to today. " +
      "`action: \"scan\"` re-parses every recipe without changing anything and returns " +
      "`entries` — one per changed line group: recipeId, title, rawLine, `currentRowIds` (the " +
      "stored rows), `current` (their summary) and `proposed` (the rows the parser now " +
      "produces) — plus `unitForms`. Muted recipes/lines are skipped. Can take a while on a " +
      "large collection. Apply chosen entries with recipe_reparse. " +
      "`action: \"mutes\"` lists the mutes (recipes or single lines excluded from the scan).",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ action: z.enum(["scan", "mutes"]) }),
    covers: ["POST /recipes/reparse-scan", "GET /recipes/reparse-mutes"],
    run: ({ action }) =>
      action === "scan"
        ? callRoute(reparseScanRoute, { method: "POST", path: "/api/v1/recipes/reparse-scan" })
        : callRoute(listMutesRoute, { method: "GET", path: "/api/v1/recipes/reparse-mutes" }),
  }),
  defineTool({
    name: "recipe_reparse",
    title: "Rezepte neu parsen: anwenden",
    description:
      "Act on recipe_reparse_scan results. " +
      "`action: \"apply\"` writes re-parsed rows, all or nothing: `recipes` = [{ recipeId, " +
      "replacements: [{ replaceRowIds: <entry.currentRowIds>, rows: [...] }] }]. Each row is " +
      "built from a `proposed` row: ingredientName = name, ingredientId, quantity, " +
      "quantityLow, quantifierId (then quantity null), displayQuantifier = quantifierSource, " +
      "unitId = unit.id, displayUnit = unit.name, notes, isOptional, fixedAmount, rawLine = " +
      "the entry's rawLine, isAlternative. Answers 409 with `stale` groups when a recipe " +
      "changed since the scan (scan again). Optional `newIngredientDefaults` as in " +
      "recipe_create. " +
      "`action: \"mute\"` excludes `recipeId` (whole recipe) or, with `rawLine`, one line of " +
      "it from future scans; returns the mute id. `action: \"unmute\"` removes the mute `id` " +
      "(see recipe_reparse_scan action mutes); `action: \"unmute_all\"` removes all mutes.",
    scope: "nomly:write",
    inputSchema: z.object({
      action: z.enum(["apply", "mute", "unmute", "unmute_all"]),
      recipes: reparseApplySchema.shape.recipes
        .optional()
        .describe("action apply: the recipes and line groups to replace."),
      newIngredientDefaults: reparseApplySchema.shape.newIngredientDefaults.describe(
        "action apply: defaults for articles the apply creates.",
      ),
      recipeId: z.number().int().positive().optional().describe("action mute: the recipe."),
      rawLine: z
        .string()
        .nullable()
        .optional()
        .describe("action mute: the trimmed source line to mute; omit/null mutes the whole recipe."),
      id: z.number().int().positive().optional().describe("action unmute: the mute id."),
    }),
    covers: [
      "POST /recipes/reparse-apply",
      "POST /recipes/reparse-mutes",
      "DELETE /recipes/reparse-mutes",
      "DELETE /recipes/reparse-mutes/[id]",
    ],
    run: ({ action, recipes, newIngredientDefaults, recipeId: rid, rawLine, id }) => {
      switch (action) {
        case "apply":
          if (recipes == null) return Promise.resolve(invalid("action apply needs `recipes`"));
          return callRoute(reparseApplyRoute, {
            method: "POST",
            path: "/api/v1/recipes/reparse-apply",
            body: { recipes, newIngredientDefaults },
          });
        case "mute":
          if (rid == null) return Promise.resolve(invalid("action mute needs `recipeId`"));
          return callRoute(muteRoute, {
            method: "POST",
            path: "/api/v1/recipes/reparse-mutes",
            body: { recipeId: rid, rawLine: rawLine ?? null },
          });
        case "unmute":
          if (id == null) return Promise.resolve(invalid("action unmute needs `id`"));
          return callRoute(unmuteRoute, {
            method: "DELETE",
            path: `/api/v1/recipes/reparse-mutes/${id}`,
            params: { id: String(id) },
          });
        case "unmute_all":
          return callRoute(unmuteAllRoute, { method: "DELETE", path: "/api/v1/recipes/reparse-mutes" });
      }
    },
  }),
];
