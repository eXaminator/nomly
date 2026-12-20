import { McpServer } from "@modelcontextprotocol/server";

import type { McpScope } from "@/lib/auth/server";
import { toToolResult } from "./result";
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

const INSTRUCTIONS = `nomly is a household's cookbook, weekly meal planner and shared shopping list.
- Recipes have ingredients that reference "articles" (Zutaten/Artikel) with units; tags group recipes.
- The meal plan assigns recipes to days; planned meals can put their ingredients on the shopping list.
- The shopping list is shared by everyone in the household and updates live on their devices.
- "Staples" (Standards) are recurring article groups; supermarkets sort the list by category.
Ids are numbers. All texts in the app are German.`;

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
  for (const tool of toolsForScopes(scopes)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      async (args: unknown) => toToolResult(await tool.run(args as never)),
    );
  }
  return server;
}
