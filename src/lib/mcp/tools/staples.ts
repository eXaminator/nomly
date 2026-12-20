import { z } from "zod";

import {
  GET as listGroupsRoute,
  POST as createOrReorderGroupsRoute,
} from "@/app/api/v1/staple-groups/route";
import {
  DELETE as deleteGroupRoute,
  GET as getGroupRoute,
  PATCH as updateGroupRoute,
} from "@/app/api/v1/staple-groups/[id]/route";
import { POST as addGroupItemRoute } from "@/app/api/v1/staple-groups/[id]/items/route";
import { POST as addGroupItemsBulkRoute } from "@/app/api/v1/staple-groups/[id]/items/bulk/route";
import {
  DELETE as deleteGroupItemRoute,
  PATCH as updateGroupItemRoute,
} from "@/app/api/v1/staple-groups/[id]/items/[itemId]/route";
import { callRoute, type RouteResult } from "../call-route";
import { defineTool } from "../tool";

const id = z.number().int().positive();
const groupName = z.string().min(1).max(120);

function badRequest(error: string): RouteResult {
  return { status: 400, ok: false, data: { error } };
}

const STAPLES =
  'Staple groups ("Standards" / "Standardlisten") are named, reusable lists of articles the ' +
  'household buys regularly (e.g. "Grundbedarf", "Drogerie"), each item with an optional preset ' +
  "amount and note. They are put on the shopping list via `shopping_add_from` (source staples).";

export const stapleTools = [
  defineTool({
    name: "staple_groups_get",
    title: "Standards anzeigen",
    description:
      `${STAPLES} Without \`id\`: all groups (id, name, order, item count). With \`id\`: one ` +
      "group with its items (item id, article, amount, unit, note, order).",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ id: id.optional().describe("Staple group id; omit to list all.") }),
    covers: ["GET /staple-groups", "GET /staple-groups/[id]"],
    run: ({ id: groupId }) =>
      groupId == null
        ? callRoute(listGroupsRoute, { method: "GET", path: "/api/v1/staple-groups" })
        : callRoute(getGroupRoute, {
            method: "GET",
            path: `/api/v1/staple-groups/${groupId}`,
            params: { id: String(groupId) },
          }),
  }),
  defineTool({
    name: "staple_groups_manage",
    title: "Standards verwalten",
    description:
      `${STAPLES} Actions:\n` +
      "- `create` (name): new empty group; names are unique.\n" +
      "- `update` (id, name and/or filterByCadence): rename the group or change its settings. " +
      "`filterByCadence: true` makes adding the group to the shopping list offer only the " +
      "articles due by their buying cadence (plus those with too little purchase history to " +
      "tell); the others stay available behind \"alle anzeigen\".\n" +
      "- `rename` (id, name): same as `update` with a name.\n" +
      "- `delete` (id): delete the group and its items; its contributions leave the shopping " +
      "list (items with nothing else left disappear).\n" +
      "- `reorder` (order): all group ids in the new display order.\n" +
      "Use `staple_group_items` for the articles inside a group.",
    scope: "nomly:write",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      action: z.enum(["create", "update", "rename", "delete", "reorder"]),
      id: id.optional().describe("For update, rename and delete."),
      name: groupName.optional().describe("For create, update and rename."),
      filterByCadence: z
        .boolean()
        .optional()
        .describe("For update: offer only due articles when adding the group."),
      order: z.array(id).min(1).optional().describe("For reorder: group ids in display order."),
    }),
    covers: ["POST /staple-groups", "PATCH /staple-groups/[id]", "DELETE /staple-groups/[id]"],
    run: async (a) => {
      if (a.action === "create" || a.action === "reorder") {
        const body = a.action === "create" ? { name: a.name } : { reorder: a.order };
        if (a.action === "create" && a.name == null) return badRequest("create needs name");
        if (a.action === "reorder" && a.order == null) return badRequest("reorder needs order");
        return callRoute(createOrReorderGroupsRoute, { method: "POST", path: "/api/v1/staple-groups", body });
      }
      if (a.id == null) return badRequest(`${a.action} needs id`);
      const call = { path: `/api/v1/staple-groups/${a.id}`, params: { id: String(a.id) } };
      if (a.action === "delete") return callRoute(deleteGroupRoute, { method: "DELETE", ...call });
      if (a.name == null && a.filterByCadence == null) {
        return badRequest(`${a.action} needs name${a.action === "update" ? " or filterByCadence" : ""}`);
      }
      return callRoute(updateGroupRoute, {
        method: "PATCH",
        ...call,
        body: { name: a.name, filterByCadence: a.filterByCadence },
      });
    },
  }),
  defineTool({
    name: "staple_group_items",
    title: "Artikel in Standards bearbeiten",
    description:
      "Edit the articles inside a staple group (Standards; get ids from `staple_groups_get`). " +
      "Quantity and unit must be given together or both left empty (no preset amount). " +
      "Actions:\n" +
      "- `add` (groupId, ingredientId, quantity?, unitId?, note?): an article may appear only " +
      "once per group.\n" +
      "- `add_many` (groupId, items: [{ingredientId, quantity?, unitId?}]): add several articles at " +
      "once; an item without quantity and unit gets 1 of the article's default unit (no preset " +
      "amount without one). Articles already in the group are skipped. " +
      "Returns addedIds and skippedIds.\n" +
      "- `update` (groupId, itemId, any of ingredientId, quantity, unitId, note, sortOrder).\n" +
      "- `remove` (groupId, itemId).",
    scope: "nomly:write",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      action: z.enum(["add", "add_many", "update", "remove"]),
      groupId: id.describe("Staple group id."),
      itemId: id.optional().describe("Group item id, for update and remove."),
      ingredientId: id.optional().describe("Article id; required for add."),
      items: z
        .array(
          z.object({
            ingredientId: id,
            quantity: z.number().positive().nullable().optional(),
            unitId: id.nullable().optional(),
          }),
        )
        .min(1)
        .max(500)
        .optional()
        .describe("Articles with optional amounts; required for add_many."),
      quantity: z.number().positive().nullable().optional(),
      unitId: id.nullable().optional(),
      note: z.string().max(500).nullable().optional(),
      sortOrder: z.number().int().nonnegative().optional().describe("For update only."),
    }),
    covers: [
      "POST /staple-groups/[id]/items",
      "POST /staple-groups/[id]/items/bulk",
      "PATCH /staple-groups/[id]/items/[itemId]",
      "DELETE /staple-groups/[id]/items/[itemId]",
    ],
    run: async ({ action, groupId, itemId, sortOrder, items, ...fields }) => {
      if (action === "add_many") {
        if (!items?.length) return badRequest("add_many needs items");
        return callRoute(addGroupItemsBulkRoute, {
          method: "POST",
          path: `/api/v1/staple-groups/${groupId}/items/bulk`,
          params: { id: String(groupId) },
          body: { items },
        });
      }
      if (items !== undefined) return badRequest("items is only for add_many");
      if (action === "add") {
        if (fields.ingredientId == null) return badRequest("add needs ingredientId");
        if (sortOrder !== undefined) return badRequest("sortOrder is only for update");
        return callRoute(addGroupItemRoute, {
          method: "POST",
          path: `/api/v1/staple-groups/${groupId}/items`,
          params: { id: String(groupId) },
          body: fields,
        });
      }
      if (itemId == null) return badRequest(`${action} needs itemId`);
      const call = {
        path: `/api/v1/staple-groups/${groupId}/items/${itemId}`,
        params: { id: String(groupId), itemId: String(itemId) },
      };
      if (action === "remove") return callRoute(deleteGroupItemRoute, { method: "DELETE", ...call });
      return callRoute(updateGroupItemRoute, {
        method: "PATCH",
        ...call,
        body: { ...fields, ...(sortOrder !== undefined ? { sortOrder } : {}) },
      });
    },
  }),
];
