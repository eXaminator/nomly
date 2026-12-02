import { NextResponse } from "next/server";
import { LOGO_MAX_EDGE_PX, savePhotoBuffer } from "@/lib/photos";
import { FetchError, fetchUrl } from "@/lib/recipe-import/fetch";

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Stores an uploaded image: multipart `photo`, a raw body, or JSON
 * `{ "url": "https://…" }` to download it from the web. `?kind=logo` stores a
 * small (logo-sized) image instead of a full photo.
 */
export async function POST(request: Request) {
  const kind = new URL(request.url).searchParams.get("kind");
  const ct = request.headers.get("content-type") ?? "";
  let buf: Buffer;
  if (ct.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    if (!url) {
      return NextResponse.json({ error: "missing url" }, { status: 400 });
    }
    try {
      const res = await fetchUrl(url, {
        accept: "image/*",
        timeoutMs: 20_000,
        maxBytes: MAX_BYTES,
      });
      buf = res.body;
    } catch (e) {
      return NextResponse.json(
        {
          error:
            e instanceof FetchError
              ? `Bild konnte nicht geladen werden: ${e.message}`
              : "Bild konnte nicht geladen werden.",
        },
        { status: 422 },
      );
    }
  } else if (ct.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("photo");
    if (!(file instanceof Blob)) {
      return NextResponse.json({ error: "missing photo field" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "photo too large" }, { status: 413 });
    }
    buf = Buffer.from(await file.arrayBuffer());
  } else {
    const ab = await request.arrayBuffer();
    if (ab.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "photo too large" }, { status: 413 });
    }
    buf = Buffer.from(ab);
  }

  try {
    const path = await savePhotoBuffer(
      buf,
      kind === "logo"
        ? { maxEdgePx: LOGO_MAX_EDGE_PX, trimTransparent: true }
        : undefined,
    );
    return NextResponse.json({ path }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "decode failed" },
      { status: 415 },
    );
  }
}
