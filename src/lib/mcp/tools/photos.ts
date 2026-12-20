import { z } from "zod";

import { POST as uploadPhotoRoute } from "@/app/api/v1/photos/route";
import { GET as getPhotoRoute } from "@/app/api/v1/photos/[filename]/route";
import { callRoute } from "../call-route";
import { defineTool } from "../tool";

export const photoTools = [
  defineTool({
    name: "photo_upload",
    title: "Foto hochladen",
    description:
      "Store an image in nomly and get its `path` (\"photos/<uuid>.webp\") to use as a " +
      "recipe's `photoPath` (recipe_create / recipe_update) or as a supermarket logo. Give " +
      "either `url` (the server downloads the image) or `base64` (the image bytes, " +
      "base64-encoded, any common format). The image is re-encoded as WebP and scaled down. " +
      "`kind: \"logo\"` stores a small logo instead of a full photo.",
    scope: "nomly:write",
    inputSchema: z.object({
      url: z.string().url().optional().describe("http(s) URL of the image to download."),
      base64: z.string().min(1).optional().describe("The image file, base64-encoded (no data: prefix)."),
      mimeType: z
        .string()
        .regex(/^image\/[\w.+-]+$/)
        .optional()
        .describe("With base64: the image type, e.g. image/jpeg."),
      kind: z.enum(["photo", "logo"]).default("photo"),
    }),
    covers: ["POST /photos"],
    run: async ({ url, base64, mimeType, kind }) => {
      if ((url == null) === (base64 == null)) {
        return { status: 400, ok: false, data: { error: "give exactly one of url or base64" } };
      }
      const call = {
        method: "POST" as const,
        path: "/api/v1/photos",
        query: { kind: kind === "logo" ? "logo" : undefined },
      };
      if (url != null) return callRoute(uploadPhotoRoute, { ...call, body: { url } });
      const data = Buffer.from(base64!.replace(/^data:[^,]*,/, ""), "base64");
      if (data.byteLength === 0) {
        return { status: 400, ok: false, data: { error: "base64 decodes to no bytes" } };
      }
      return callRoute(uploadPhotoRoute, {
        ...call,
        rawBody: { data: new Uint8Array(data), contentType: mimeType ?? "application/octet-stream" },
      });
    },
  }),
  defineTool({
    name: "photo_get",
    title: "Foto anzeigen",
    description:
      "Show a stored image (a recipe's `photoPath`, a supermarket logo) as image content. " +
      "Accepts the path as stored (\"photos/<uuid>.webp\") or just the file name.",
    scope: "nomly:read",
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: z.object({
      path: z.string().min(1).describe("\"photos/<uuid>.webp\" or \"<uuid>.webp\"."),
    }),
    covers: ["GET /photos/[filename]"],
    run: ({ path }) => {
      const filename = path.split("/").pop() ?? "";
      return callRoute(getPhotoRoute, {
        method: "GET",
        path: `/api/v1/photos/${encodeURIComponent(filename)}`,
        params: { filename },
      });
    },
  }),
];
