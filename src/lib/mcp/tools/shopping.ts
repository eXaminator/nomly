import { z } from "zod";

import { GET as getShoppingRoute } from "@/app/api/v1/shopping/route";
import { POST as addItemRoute } from "@/app/api/v1/shopping/items/route";
import {
  DELETE as deleteItemRoute,
  PATCH as patchItemRoute,
} from "@/app/api/v1/shopping/items/[id]/route";
import { callRoute } from "../call-route";
import { defineTool } from "../tool";

const quantity = z.number().positive().nullable().optional();
const unitId = z.number().int().positive().nullable().optional().describe("Unit id (see units).");
const note = z.string().nullable().optional();

export const shoppingTools = [
  defineTool({
    name: "shopping_list_get",
    title: "Einkaufsliste anzeigen",
    description:
      "The shared shopping list: every item with its article, amounts per unit, check state, " +
      "note, category and where it came from (planned meals, staples, manual).",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /shopping"],
    run: () => callRoute(getShoppingRoute, { method: "GET", path: "/api/v1/shopping" }),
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
        return { status: 400, ok: false, data: { error: "give exactly one of ingredientId or name" } };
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
        path: `/api/v1/shopping/items/${id}`,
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
        path: `/api/v1/shopping/items/${id}`,
        params: { id: String(id) },
      }),
  }),
];
