import { z } from "zod";

import { GET as listTokensRoute, POST as createTokenRoute } from "@/app/api/v1/api-tokens/route";
import { DELETE as revokeTokenRoute } from "@/app/api/v1/api-tokens/[id]/route";
import { GET as listUsersRoute } from "@/app/api/v1/users/route";
import { DELETE as deleteUserRoute } from "@/app/api/v1/users/[id]/route";
import { callRoute } from "../call-route";
import { defineTool } from "../tool";

/** Household administration: user accounts and the API tokens for machines. */
export const adminTools = [
  defineTool({
    name: "admin_users_list",
    title: "Benutzer auflisten",
    description:
      "The household's user accounts (`{ items: [{ id, name }] }`). User ids are text. Users are " +
      "created by logging in through the identity provider; there is no create.",
    scope: "nomly:admin",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /users"],
    run: () => callRoute(listUsersRoute, { method: "GET", path: "/api/v1/users" }),
  }),
  defineTool({
    name: "admin_user_delete",
    title: "Benutzer entfernen",
    description:
      "Remove a user account: their sessions, login link and favorites are deleted; their recorded " +
      "purchases stay without the name. They come back (without favorites) on their next login. " +
      "Get the id from admin_users_list and confirm with the user first.",
    scope: "nomly:admin",
    annotations: { destructiveHint: true, idempotentHint: true },
    inputSchema: z.object({ id: z.string().min(1).describe("User id (text).") }),
    covers: ["DELETE /users/[id]"],
    run: ({ id }) =>
      callRoute(deleteUserRoute, {
        method: "DELETE",
        path: `/api/v1/users/${encodeURIComponent(id)}`,
        params: { id },
      }),
  }),
  defineTool({
    name: "admin_api_tokens_list",
    title: "API-Tokens auflisten",
    description:
      "The active static API tokens machines (scripts, Home Assistant) use as `Authorization: Bearer`: " +
      "id, name, scope, createdAt, lastUsedAt — never the secret. Manage them with `admin_api_tokens`.",
    scope: "nomly:admin",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    covers: ["GET /api-tokens"],
    run: () => callRoute(listTokensRoute, { method: "GET", path: "/api/v1/api-tokens" }),
  }),
  defineTool({
    name: "admin_api_tokens",
    title: "API-Tokens anlegen oder widerrufen",
    description:
      "Create or revoke a static API token for machines (scripts, Home Assistant). " +
      "`action: \"create\"` with `name` and optional `scope` → mints a token and returns its secret " +
      "`token` exactly ONCE; it cannot be shown again, so hand it to the user right away. Scope " +
      "`full` (default) = the whole API; `embed` = only the /embed pages for a Home Assistant iframe (reads plus a few toggles). " +
      "`action: \"revoke\"` with `id` (see `admin_api_tokens_list`) → the token stops working immediately (destructive).",
    scope: "nomly:admin",
    annotations: { destructiveHint: true },
    inputSchema: z.object({
      action: z.enum(["create", "revoke"]),
      name: z.string().trim().min(1).max(80).optional().describe("create: a label for the token."),
      scope: z.enum(["full", "embed"]).optional().describe("create: what the token may access."),
      id: z.number().int().positive().optional().describe("revoke: the token id (see admin_api_tokens_list)."),
    }),
    covers: ["POST /api-tokens", "DELETE /api-tokens/[id]"],
    run: async ({ action, name, scope, id }) => {
      switch (action) {
        case "create":
          if (name === undefined) return { status: 400, ok: false, data: { error: "create needs name" } };
          return callRoute(createTokenRoute, {
            method: "POST",
            path: "/api/v1/api-tokens",
            body: { name, scope },
          });
        case "revoke":
          if (id === undefined) return { status: 400, ok: false, data: { error: "revoke needs id" } };
          return callRoute(revokeTokenRoute, {
            method: "DELETE",
            path: `/api/v1/api-tokens/${id}`,
            params: { id: String(id) },
          });
      }
    },
  }),
];
