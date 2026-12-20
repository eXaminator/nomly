import { z } from "zod";

import { GET as calendarEventsRoute } from "@/app/api/v1/calendar-events/route";
import {
  GET as listMealsRoute,
  POST as createMealRoute,
} from "@/app/api/v1/meal-plans/route";
import {
  DELETE as deleteMealRoute,
  PATCH as patchMealRoute,
} from "@/app/api/v1/meal-plans/[id]/route";
import { POST as duplicateNextRoute } from "@/app/api/v1/meal-plans/[id]/duplicate-next/route";
import { POST as moveMealRoute } from "@/app/api/v1/meal-plans/[id]/move/route";
import { POST as reorderMealRoute } from "@/app/api/v1/meal-plans/[id]/reorder/route";
import { GET as shoppingImpactRoute } from "@/app/api/v1/meal-plans/[id]/shopping-impact/route";
import { GET as upcomingUsesRoute } from "@/app/api/v1/meal-plans/[id]/upcoming-ingredient-uses/route";
import { POST as deleteWithShoppingRoute } from "@/app/api/v1/meal-plans/[id]/with-shopping/route";
import { POST as reorderDayRoute } from "@/app/api/v1/meal-plans/reorder-day/route";
import { GET as remindersRoute } from "@/app/api/v1/reminders/route";
import {
  GET as getPlannerSettingsRoute,
  PATCH as patchPlannerSettingsRoute,
} from "@/app/api/v1/settings/planner/route";
import { ISO_DATE_RE } from "@/lib/meal-plans/dates";
import { callRoute } from "../call-route";
import { defineTool } from "../tool";

const isoDate = z.string().regex(ISO_DATE_RE, "expected YYYY-MM-DD");
const mealId = z.number().int().positive().describe("Planned meal id (from `meal_plan_list`).");
const range = {
  from: isoDate.describe("First day, YYYY-MM-DD (inclusive)."),
  to: isoDate.describe("Last day, YYYY-MM-DD (inclusive, ≥ from)."),
};
const servingsOverride = z
  .number()
  .int()
  .positive()
  .nullable()
  .optional()
  .describe("Portions to cook for this meal; null falls back to the recipe's servings.");
const note = z.string().nullable().optional().describe("Free-text note on the meal; null clears it.");
const isLeftover = z
  .boolean()
  .optional()
  .describe(
    "A leftover day: eating what was cooked earlier. Leftovers never put ingredients on the " +
      "shopping list, trigger no recipe reminders and do not count as cooking the recipe.",
  );

/** Shared explanation of the planner's model, prefixed to the plan tools. */
const PLAN_MODEL =
  "nomly's meal plan is a list of planned meals per calendar day (dates as YYYY-MM-DD, no " +
  "time of day and no breakfast/lunch/dinner slots). A day can hold any number of meals; " +
  "their order within the day is `sortOrder` (0 = first). Each meal references one recipe. ";

const bad = (error: string) => ({ status: 400, ok: false, data: { error } });

export const planTools = [
  defineTool({
    name: "meal_plan_list",
    title: "Speiseplan anzeigen",
    description:
      PLAN_MODEL +
      "Lists the meals planned from `from` to `to` (inclusive), ordered by date and position: " +
      "id, date, recipe (id, title, servings, diet), effective servings and override, note, " +
      "leftover flag and whether the meal has put anything on the shopping list. Also returns " +
      "the recipe reminders due in that range. The planner usually shows one week; " +
      "`planner_settings_get` tells which weekday it starts on and how many days it shows.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object(range),
    covers: ["GET /meal-plans"],
    run: ({ from, to }) =>
      callRoute(listMealsRoute, { method: "GET", path: "/api/v1/meal-plans", query: { from, to } }),
  }),
  defineTool({
    name: "meal_plan_add",
    title: "Mahlzeit einplanen",
    description:
      PLAN_MODEL +
      "Plans a recipe on a day; it is appended after that day's existing meals. Returns the new " +
      "meal id. Find recipe ids with `recipes_search`. Planning a meal does NOT put its " +
      "ingredients on the shopping list — preview with `shopping_add_preview` and add with " +
      "`shopping_add_from` (source `meals`).",
    scope: "nomly:write",
    inputSchema: z.object({
      recipeId: z.number().int().positive().describe("Recipe id (from `recipes_search`)."),
      date: isoDate.describe("Day to plan the meal on, YYYY-MM-DD."),
      servingsOverride,
      note,
      isLeftover,
    }),
    covers: ["POST /meal-plans"],
    run: (body) =>
      callRoute(createMealRoute, { method: "POST", path: "/api/v1/meal-plans", body }),
  }),
  defineTool({
    name: "meal_plan_update",
    title: "Mahlzeit ändern",
    description:
      "Changes a planned meal's portions, note or leftover flag (only the fields given). " +
      "Changing the portions scales this meal's amounts already on the shopping list " +
      "proportionally. To change the day or order use `meal_plan_arrange`.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({ id: mealId, servingsOverride, note, isLeftover }),
    covers: ["PATCH /meal-plans/[id]"],
    run: ({ id, ...patch }) =>
      callRoute(patchMealRoute, {
        method: "PATCH",
        path: `/api/v1/meal-plans/${id}`,
        params: { id: String(id) },
        body: patch,
      }),
  }),
  defineTool({
    name: "meal_plan_delete",
    title: "Mahlzeit löschen",
    description:
      "Removes a planned meal. What happens to the ingredients this meal put on the shopping " +
      "list is chosen with `shopping`: omitted or \"keep\" leaves them on the list (detached " +
      "from the meal, amounts unchanged); \"subtract\" removes this meal's amounts from the list " +
      "and drops items that have nothing else left. Check `meal_plan_insights` " +
      "(kind \"shopping_impact\") first to see whether the meal contributes anything.",
    scope: "nomly:write",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      id: mealId,
      shopping: z
        .enum(["keep", "subtract"])
        .optional()
        .describe("Shopping-list handling; default keeps the items on the list."),
    }),
    covers: ["DELETE /meal-plans/[id]", "POST /meal-plans/[id]/with-shopping"],
    run: ({ id, shopping }) => {
      const params = { id: String(id) };
      if (!shopping) {
        return callRoute(deleteMealRoute, {
          method: "DELETE",
          path: `/api/v1/meal-plans/${id}`,
          params,
        });
      }
      return callRoute(deleteWithShoppingRoute, {
        method: "POST",
        path: `/api/v1/meal-plans/${id}/with-shopping`,
        params,
        body: { mode: shopping },
      });
    },
  }),
  defineTool({
    name: "meal_plan_arrange",
    title: "Speiseplan umsortieren",
    description:
      PLAN_MODEL +
      "Rearranges the plan. Actions:\n" +
      "- \"move\" (`id`, `date`): move the meal to another day, appended at the end of it. " +
      "Its shopping-list entries follow it to the new day.\n" +
      "- \"reorder\" (`id`, `direction`): \"up\"/\"down\" swaps with the neighbouring meal of the " +
      "same day; at the first/last position it moves to the end of the previous / start of " +
      "the next day instead.\n" +
      "- \"reorder_day\" (`date`, `orderedIds`): set the full order of one day's meals; ids not " +
      "on that day are ignored.\n" +
      "- \"duplicate_next\" (`id`): copy the meal to the next day as a leftover (same recipe and " +
      "portions); returns the new meal id.",
    scope: "nomly:write",
    inputSchema: z.object({
      action: z.enum(["move", "reorder", "reorder_day", "duplicate_next"]),
      id: mealId.optional().describe("Meal id — move, reorder, duplicate_next."),
      date: isoDate.optional().describe("YYYY-MM-DD — target day (move) or the day to reorder (reorder_day)."),
      direction: z.enum(["up", "down"]).optional().describe("reorder only."),
      orderedIds: z
        .array(z.number().int().positive())
        .optional()
        .describe("reorder_day only: that day's meal ids in the desired order."),
    }),
    covers: [
      "POST /meal-plans/[id]/move",
      "POST /meal-plans/[id]/reorder",
      "POST /meal-plans/reorder-day",
      "POST /meal-plans/[id]/duplicate-next",
    ],
    run: ({ action, id, date, direction, orderedIds }) => {
      if (action === "reorder_day") {
        if (!date || !orderedIds) return Promise.resolve(bad("reorder_day needs date and orderedIds"));
        return callRoute(reorderDayRoute, {
          method: "POST",
          path: "/api/v1/meal-plans/reorder-day",
          body: { date, orderedIds },
        });
      }
      if (id == null) return Promise.resolve(bad(`${action} needs id`));
      const params = { id: String(id) };
      if (action === "move") {
        if (!date) return Promise.resolve(bad("move needs date"));
        return callRoute(moveMealRoute, {
          method: "POST",
          path: `/api/v1/meal-plans/${id}/move`,
          params,
          body: { date },
        });
      }
      if (action === "reorder") {
        if (!direction) return Promise.resolve(bad("reorder needs direction"));
        return callRoute(reorderMealRoute, {
          method: "POST",
          path: `/api/v1/meal-plans/${id}/reorder`,
          params,
          body: { direction },
        });
      }
      return callRoute(duplicateNextRoute, {
        method: "POST",
        path: `/api/v1/meal-plans/${id}/duplicate-next`,
        params,
      });
    },
  }),
  defineTool({
    name: "meal_plan_insights",
    title: "Mahlzeit: Einkauf und Zutaten",
    description:
      "Read-only facts about one planned meal. Kinds:\n" +
      "- \"shopping_impact\": how many shopping-list items this meal currently contributes to " +
      "(`itemCount`) — decides whether deleting it should ask about the shopping list.\n" +
      "- \"upcoming_ingredient_uses\": for each ingredient (by ingredient id), the meals in the " +
      "days after this meal (one planner window, `daysVisible` days) that use it too, with " +
      "amounts — useful to buy or cook once for several meals.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      kind: z.enum(["shopping_impact", "upcoming_ingredient_uses"]),
      id: mealId,
    }),
    covers: ["GET /meal-plans/[id]/shopping-impact", "GET /meal-plans/[id]/upcoming-ingredient-uses"],
    run: ({ kind, id }) =>
      kind === "shopping_impact"
        ? callRoute(shoppingImpactRoute, {
            method: "GET",
            path: `/api/v1/meal-plans/${id}/shopping-impact`,
            params: { id: String(id) },
          })
        : callRoute(upcomingUsesRoute, {
            method: "GET",
            path: `/api/v1/meal-plans/${id}/upcoming-ingredient-uses`,
            params: { id: String(id) },
          }),
  }),
  defineTool({
    name: "planner_settings_get",
    title: "Planer-Einstellungen anzeigen",
    description:
      "The household's planner view settings: `daysVisible` (how many consecutive days the " +
      "planner shows, 1–28, default 7) and `startWeekday` (ISO weekday the planner window " +
      "starts on, 1 = Monday … 7 = Sunday). Together they define \"the current week\" of the plan.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /settings/planner"],
    run: () =>
      callRoute(getPlannerSettingsRoute, { method: "GET", path: "/api/v1/settings/planner" }),
  }),
  defineTool({
    name: "planner_settings_update",
    title: "Planer-Einstellungen ändern",
    description:
      "Changes the planner view settings for the whole household (only the fields given). " +
      "Returns the resulting settings. See `planner_settings_get` for their meaning.",
    scope: "nomly:write",
    annotations: { idempotentHint: true },
    inputSchema: z.object({
      daysVisible: z.number().int().min(1).max(28).optional().describe("Days shown, 1–28."),
      startWeekday: z
        .number()
        .int()
        .min(1)
        .max(7)
        .optional()
        .describe("ISO weekday the window starts on, 1 = Monday … 7 = Sunday."),
    }),
    covers: ["PATCH /settings/planner"],
    run: (body) =>
      callRoute(patchPlannerSettingsRoute, {
        method: "PATCH",
        path: "/api/v1/settings/planner",
        body,
      }),
  }),
  defineTool({
    name: "reminders_list",
    title: "Erinnerungen anzeigen",
    description:
      "Recipe reminders due from `from` to `to` (inclusive). A recipe can carry reminders such " +
      "as \"take the meat out of the freezer\" N days before it is cooked at a given hour; " +
      "nomly derives concrete reminders from the meals planned (leftover days excluded). Each " +
      "has its due `date` and `time`, the meal's date and the recipe. Optionally only those " +
      "due at one local `hour`.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({
      ...range,
      hour: z.number().int().min(0).max(23).optional().describe("Only reminders due at this local hour (0–23)."),
    }),
    covers: ["GET /reminders"],
    run: (query) => callRoute(remindersRoute, { method: "GET", path: "/api/v1/reminders", query }),
  }),
  defineTool({
    name: "calendar_events",
    title: "Kalendertermine anzeigen",
    description:
      "The household's calendar appointments from `from` to `to` (inclusive), grouped by date " +
      "(YYYY-MM-DD) — the events of all enabled iCal feeds (see `ical_feeds_get`), as the " +
      "planner shows them next to the meals. Use it to plan around appointments (e.g. a quick " +
      "meal on a busy evening). Serves the cached feed data; stale feeds refresh in the background.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object(range),
    covers: ["GET /calendar-events"],
    run: ({ from, to }) =>
      callRoute(calendarEventsRoute, {
        method: "GET",
        path: "/api/v1/calendar-events",
        query: { from, to },
      }),
  }),
];
