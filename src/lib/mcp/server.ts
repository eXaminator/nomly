import { McpServer } from "@modelcontextprotocol/server";

import type { McpScope } from "@/lib/auth/server";
import { currentPrincipal } from "@/lib/auth/principal";
import { logMcpCall } from "./log";
import { toToolResult, type ToolResult } from "./result";
import type { NomlyTool } from "./tool";
import { adminTools } from "./tools/admin";
import { icalTools } from "./tools/ical";
import { ingredientTools } from "./tools/ingredients";
import { masterdataTools } from "./tools/masterdata";
import { photoTools } from "./tools/photos";
import { planTools } from "./tools/plan";
import { recipeTools } from "./tools/recipes";
import { shoppingTools } from "./tools/shopping";
import { stapleTools } from "./tools/staples";

/** Every MCP tool nomly offers. */
export const ALL_TOOLS: readonly NomlyTool[] = [
  ...recipeTools,
  ...photoTools,
  ...planTools,
  ...icalTools,
  ...shoppingTools,
  ...stapleTools,
  ...masterdataTools,
  ...ingredientTools,
  ...adminTools,
];

export const INSTRUCTIONS = `nomly is a household's cookbook, meal planner and shared shopping list. All texts are German.
- Recipes have ingredient lines that reference articles (Zutaten/Artikel) with units; tags label recipes.
- The meal plan puts recipes on calendar days. Planning a meal does not touch the shopping list; adding its ingredients is a separate step.
- The shopping list is shared by the whole household and updates live on everyone's devices.
- Staple groups (Standards) are reusable article lists; supermarkets order the list by category and walking order.
Ids are numbers, except user ids (text). Find ids with the list/search tools before changing anything.
Ask the user before deleting, merging or clearing. The prompt \`nomly_guide\` explains the domain and the common workflows in more detail.`;

/** The longer domain guide, offered as the MCP prompt `nomly_guide`. */
export const GUIDE = `# nomly — Leitfaden

nomly is one household's cookbook, meal planner and shared shopping list. Everything the people see is German; answer them in German unless they write otherwise.

## Concepts
- **Article (Zutat/Artikel)**: a thing you buy or cook with ("Zwiebel", "Hafermilch"). Recipe lines, staple items and shopping items all point to articles. Articles have aliases, a default unit and category, unit conversions and a diet class.
- **Recipe**: title, servings, times, tags, sections of ingredient lines (amount + unit + article, optional alternatives) and steps.
- **Meal plan (Wochenplan)**: meals on calendar days (YYYY-MM-DD), any number per day, ordered by position. No breakfast/lunch/dinner slots. The planner window ("this week") is \`daysVisible\` days starting at \`startWeekday\` — see \`planner_settings_get\`. Household appointments from iCal feeds: \`calendar_events\`.
- **Shopping list**: one list for the household. Each item is an article with amounts per unit and keeps track of where it came from — planned meals, staple groups or manual additions — so removing a meal or a staple group can take its contribution off again.
- **Staples (Standards)**: named reusable article lists ("Grundbedarf", "Drogerie").
- **Due soon (fällig)**: articles whose purchase rhythm (learned from at least three purchases) says they run out within the planner window.
- **Stock (Auf Lager)**: what is still at home; it is subtracted from what the list needs.
- **Supermarkets**: each has its own category order and a learned walking order; articles can be marked unavailable in a store.

## Common jobs
- Find a recipe: \`recipes_search\`, then \`recipe_get\` for ingredients and steps.
- Plan the week: \`meal_plan_list\` for what is planned, \`meal_plan_add\` per meal, then \`shopping_add_preview\` (source \`meals\`) and \`shopping_add_from\` to put the ingredients on the list — only after the user agreed on what to add.
- Shopping: \`shopping_list_get\`; \`shopping_item_add\` by name or article id; \`shopping_item_update\` to check off (this records a purchase); \`shopping_item_stock\` / \`shopping_stock_check_preview\` for what is still at home.
- Staples: \`staple_groups_get\`, then \`shopping_add_preview\` / \`shopping_add_from\` with source \`staples\`.
- New recipe from text: \`ingredient_parse\` turns ingredient lines into amount/unit/article, then \`recipe_create\`. From a web page: \`recipe_import_url\` returns a draft to review and save with \`recipe_create\`. Photos: \`photo_upload\`.
- Master data: \`masterdata_list\` / \`masterdata_get\` per kind. Updates replace the whole record — read it first and send every field back. Check \`masterdata_impact\` before deleting or merging.

## Care
- Changes are visible to the whole household at once. Confirm before deleting, merging, clearing the list or bulk changes.
- Recipe and master-data updates replace the whole record: never send a partial object.
- A tool error starts with the HTTP status and carries the reason; fix the input instead of retrying blindly.`;

/** Run a tool for the current principal and log the call (without payload). */
async function runLogged(tool: NomlyTool, args: unknown): Promise<ToolResult> {
  const principal = currentPrincipal();
  const who = { tool: tool.name, userId: principal?.userId ?? "", clientId: principal?.clientId ?? "" };
  const started = performance.now();
  try {
    const result = await tool.run(args as never);
    const ms = Math.round(performance.now() - started);
    logMcpCall({ ...who, ms, outcome: result.ok ? "ok" : "error", status: result.status });
    return toToolResult(result);
  } catch (err) {
    logMcpCall({ ...who, ms: Math.round(performance.now() - started), outcome: "exception" });
    throw err;
  }
}

/** The tools a token with these scopes is offered. */
export function toolsForScopes(scopes: readonly string[]): NomlyTool[] {
  const granted = new Set(scopes);
  return ALL_TOOLS.filter((t) => granted.has(t.scope satisfies McpScope));
}

/**
 * A fresh MCP server for one request, offering only the tools the token's
 * scopes allow — a client granted read access does not even see write tools.
 */
export function buildMcpServer(scopes: readonly string[]): McpServer {
  const server = new McpServer(
    { name: "nomly", version: "1.0.0" },
    { instructions: INSTRUCTIONS },
  );
  server.registerPrompt(
    "nomly_guide",
    {
      title: "Leitfaden für nomly",
      description: "How nomly works and which tools to use for the common jobs.",
    },
    () => ({
      messages: [{ role: "user" as const, content: { type: "text" as const, text: GUIDE } }],
    }),
  );
  for (const tool of toolsForScopes(scopes)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      (args: unknown) => runLogged(tool, args),
    );
  }
  return server;
}
