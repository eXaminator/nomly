import { z } from "zod";

import {
  GET as listFeedsRoute,
  POST as createOrReorderFeedsRoute,
} from "@/app/api/v1/ical-feeds/route";
import {
  DELETE as deleteFeedRoute,
  GET as getFeedRoute,
  PATCH as patchFeedRoute,
} from "@/app/api/v1/ical-feeds/[id]/route";
import { POST as refreshFeedRoute } from "@/app/api/v1/ical-feeds/[id]/refresh/route";
import { callRoute } from "../call-route";
import { defineTool } from "../tool";

const feedId = z.number().int().positive().describe("Feed id (from `ical_feeds_get`).");
const color = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .optional()
  .describe("Hex color like #3b82f6 for the feed's events in the planner (create default: #3b82f6).");

const bad = (error: string) => ({ status: 400, ok: false, data: { error } });

export const icalTools = [
  defineTool({
    name: "ical_feeds_get",
    title: "Kalender-Feeds anzeigen",
    description:
      "The iCal calendar feeds (subscribed external calendars, e.g. a family or school " +
      "calendar) whose appointments the planner shows next to the meals. Without `id`: all " +
      "feeds in display order; with `id`: one feed. Each has name, URL, color, enabled flag " +
      "and fetch status (last fetch, last error). For the appointments themselves use " +
      "`calendar_events`.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true },
    inputSchema: z.object({ id: feedId.optional() }),
    covers: ["GET /ical-feeds", "GET /ical-feeds/[id]"],
    run: ({ id }) =>
      id == null
        ? callRoute(listFeedsRoute, { method: "GET", path: "/api/v1/ical-feeds" })
        : callRoute(getFeedRoute, {
            method: "GET",
            path: `/api/v1/ical-feeds/${id}`,
            params: { id: String(id) },
          }),
  }),
  defineTool({
    name: "ical_feeds_manage",
    title: "Kalender-Feeds verwalten",
    description:
      "Manage the iCal calendar feeds shown in the planner (list them with `ical_feeds_get`). " +
      "Actions:\n" +
      "- \"create\" (`name`, `url`, optional `color`): subscribe to a calendar; http(s) or " +
      "webcal:// URL. Returns the new feed. Call \"refresh\" afterwards to load its events.\n" +
      "- \"update\" (`id`, any of `name`, `url`, `color`, `enabled`): change a feed; a disabled " +
      "feed's events are hidden.\n" +
      "- \"delete\" (`id`): remove the feed.\n" +
      "- \"refresh\" (`id`): fetch the calendar from its URL now (network, up to 10 s). On " +
      "failure the last good copy is kept and the error is returned (HTTP 502).\n" +
      "- \"reorder\" (`orderedIds`): set the display order of the feeds.",
    scope: "nomly:write",
    annotations: { destructiveHint: true, openWorldHint: true },
    inputSchema: z.object({
      action: z.enum(["create", "update", "delete", "refresh", "reorder"]),
      id: feedId.optional().describe("Feed id — update, delete, refresh."),
      name: z.string().min(1).max(80).optional().describe("create (required), update."),
      url: z.string().min(1).max(2048).optional().describe("Calendar URL — create (required), update."),
      color: color.describe("Hex color like #3b82f6 — create, update."),
      enabled: z.boolean().optional().describe("update only: show or hide the feed's events."),
      orderedIds: z
        .array(z.number().int().positive())
        .min(1)
        .optional()
        .describe("reorder only: all feed ids in the desired order."),
    }),
    covers: [
      "POST /ical-feeds",
      "PATCH /ical-feeds/[id]",
      "DELETE /ical-feeds/[id]",
      "POST /ical-feeds/[id]/refresh",
    ],
    run: async ({ action, id, name, url, color, enabled, orderedIds }) => {
      if (action === "create") {
        if (!name || !url) return bad("create needs name and url");
        return callRoute(createOrReorderFeedsRoute, {
          method: "POST",
          path: "/api/v1/ical-feeds",
          body: { name, url, color },
        });
      }
      if (action === "reorder") {
        if (!orderedIds) return bad("reorder needs orderedIds");
        return callRoute(createOrReorderFeedsRoute, {
          method: "POST",
          path: "/api/v1/ical-feeds",
          body: { reorder: orderedIds },
        });
      }
      if (id == null) return bad(`${action} needs id`);
      const params = { id: String(id) };
      const path = `/api/v1/ical-feeds/${id}`;
      if (action === "update") {
        return callRoute(patchFeedRoute, {
          method: "PATCH",
          path,
          params,
          body: { name, url, color, enabled },
        });
      }
      if (action === "delete") {
        return callRoute(deleteFeedRoute, { method: "DELETE", path, params });
      }
      return callRoute(refreshFeedRoute, { method: "POST", path: `${path}/refresh`, params });
    },
  }),
];
