import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

const dir = mkdtempSync(join(tmpdir(), "nomly-photos-"));
process.env.PHOTO_DIR = dir;

afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** 400×200 transparent canvas with a 200×80 red block at (30, 20). */
async function logoWithMargins(): Promise<Buffer> {
  const block = await sharp({
    create: { width: 200, height: 80, channels: 4, background: "#cc0000" },
  })
    .png()
    .toBuffer();
  return sharp({
    create: { width: 400, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: block, left: 30, top: 20 }])
    .png()
    .toBuffer();
}

describe("opaqueBounds", () => {
  it("finds the visible box and ignores near-transparent noise", async () => {
    const { opaqueBounds } = await import("@/lib/photos");
    // 4×3, one opaque pixel at (2,1), a faint (alpha 5) one at (0,0).
    const data = new Uint8Array(4 * 3 * 4);
    data[3] = 5;
    data[(1 * 4 + 2) * 4 + 3] = 255;
    expect(opaqueBounds(data, 4, 3)).toEqual({ left: 2, top: 1, width: 1, height: 1 });
  });

  it("is null without a transparent margin or without anything visible", async () => {
    const { opaqueBounds } = await import("@/lib/photos");
    expect(opaqueBounds(new Uint8Array(2 * 2 * 4).fill(255), 2, 2)).toBeNull();
    expect(opaqueBounds(new Uint8Array(2 * 2 * 4), 2, 2)).toBeNull();
  });
});

describe("savePhotoBuffer trimTransparent", () => {
  it("cuts transparent margins off a logo", async () => {
    const { savePhotoBuffer } = await import("@/lib/photos");
    const path = await savePhotoBuffer(await logoWithMargins(), {
      maxEdgePx: 512,
      trimTransparent: true,
    });
    const meta = await sharp(join(dir, path.replace("photos/", ""))).metadata();
    expect([meta.width, meta.height]).toEqual([200, 80]);
  });

  it("leaves photos alone without the option", async () => {
    const { savePhotoBuffer } = await import("@/lib/photos");
    const path = await savePhotoBuffer(await logoWithMargins());
    const meta = await sharp(join(dir, path.replace("photos/", ""))).metadata();
    expect([meta.width, meta.height]).toEqual([400, 200]);
  });
});
