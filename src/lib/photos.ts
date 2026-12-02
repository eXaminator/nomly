import { mkdirSync, existsSync } from "node:fs";
import { writeFile, readFile, stat } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

const DATA_DIR = process.env.PHOTO_DIR
  ? resolve(process.env.PHOTO_DIR)
  : resolve(process.cwd(), "data/photos");

const MAX_EDGE_PX = 1600;
/** Store logos render at most ~48px tall; 512px leaves room for hi-dpi. */
export const LOGO_MAX_EDGE_PX = 512;
const FILENAME_RE = /^[a-f0-9-]{36}\.webp$/i;

function ensureDir(): void {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

export type PhotoPath = `photos/${string}.webp`;

/**
 * Accepts raw image bytes, normalizes to `.webp` at `<= 1600px` on the long
 * edge (or `maxEdgePx`), and writes to `data/photos/<uuid>.webp`. Returns
 * the path the row should store (e.g. `photos/abc.webp`). Transparency is
 * kept, which matters for logos.
 *
 * `trimTransparent` cuts away fully transparent margins (logos often ship
 * with uneven ones, which would push the visible logo off-center in its
 * pill). Only transparency is cut — a white or colored background is part of
 * the logo and stays.
 */
export async function savePhotoBuffer(
  buf: Buffer,
  {
    maxEdgePx = MAX_EDGE_PX,
    trimTransparent = false,
  }: { maxEdgePx?: number; trimTransparent?: boolean } = {},
): Promise<PhotoPath> {
  ensureDir();
  const filename = `${randomUUID()}.webp` as const;
  let img = sharp(buf, { failOn: "error" })
    .rotate() // honour EXIF orientation
    .resize({
      width: maxEdgePx,
      height: maxEdgePx,
      fit: "inside",
      withoutEnlargement: true,
    });
  if (trimTransparent) {
    const { data, info } = await img
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const raw = { width: info.width, height: info.height, channels: 4 as const };
    img = sharp(data, { raw });
    const box = opaqueBounds(data, info.width, info.height);
    if (box) img = img.extract(box);
  }
  const webp = await img.webp({ quality: 82 }).toBuffer();
  await writeFile(resolve(DATA_DIR, filename), webp);
  return `photos/${filename}` as PhotoPath;
}

/** Alpha at or below this counts as transparent (anti-aliasing noise). */
const TRANSPARENT_ALPHA = 8;

/**
 * Bounding box of the non-transparent pixels in RGBA `data`, or null when
 * there is no transparent margin to cut (or nothing visible at all).
 */
export function opaqueBounds(
  data: Uint8Array,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } | null {
  let top = height;
  let bottom = -1;
  let left = width;
  let right = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > TRANSPARENT_ALPHA) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }
  if (bottom < 0) return null;
  const box = { left, top, width: right - left + 1, height: bottom - top + 1 };
  return box.width === width && box.height === height ? null : box;
}

/** Reads a stored photo's raw bytes + size. Throws if the filename is bogus. */
export async function readPhoto(
  filename: string,
): Promise<{ data: Buffer; size: number }> {
  if (!FILENAME_RE.test(filename)) {
    throw new Error("invalid filename");
  }
  const path = resolve(DATA_DIR, basename(filename));
  const info = await stat(path);
  const data = await readFile(path);
  return { data, size: info.size };
}
