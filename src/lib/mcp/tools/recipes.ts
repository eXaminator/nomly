import { z } from "zod";

import { GET as listRecipesRoute } from "@/app/api/v1/recipes/route";
import { GET as getRecipeRoute } from "@/app/api/v1/recipes/[id]/route";
import { currentPrincipal } from "@/lib/auth/principal";
import { RECIPE_SORT_KEYS } from "@/lib/recipes/sort";
import { callRoute } from "../call-route";
import { defineTool } from "../tool";

const tagList = z.array(z.string().min(1)).optional();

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
];
