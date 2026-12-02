/**
 * One-off: cut transparent margins off supermarket logos uploaded before the
 * upload did it itself (uneven margins push a logo off-center in its pill).
 *
 *   node scripts/trim-logos.mts            # trim and update the DB
 *   node scripts/trim-logos.mts --dry-run  # only report
 *
 * In the container: `docker exec <nomly> node scripts/trim-logos.mts`.
 * Each trimmed logo is written as a NEW file and `logo_path` repointed:
 * photos are served with an immutable cache, so overwriting would keep old
 * copies alive in browsers and the service worker. The old file stays on disk.
 * Idempotent: an already-trimmed logo has no margin left and is skipped.
 */
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import Database from "better-sqlite3";
import sharp from "sharp";

import {
  LOGO_MAX_EDGE_PX,
  opaqueBounds,
  savePhotoBuffer,
} from "../src/lib/photos.ts";

const dryRun = process.argv.includes("--dry-run");
const dbPath = process.env.DATABASE_URL ?? "./data/nomly.db";
const photoDir = process.env.PHOTO_DIR
  ? resolve(process.env.PHOTO_DIR)
  : resolve(process.cwd(), "data/photos");

const db = new Database(dbPath);
const rows = db
  .prepare("SELECT id, name, logo_path AS logoPath FROM supermarket WHERE logo_path IS NOT NULL")
  .all() as Array<{ id: number; name: string; logoPath: string }>;
const update = db.prepare("UPDATE supermarket SET logo_path = ? WHERE id = ?");

let trimmed = 0;
for (const row of rows) {
  const file = resolve(photoDir, row.logoPath.replace(/^photos\//, ""));
  let buf: Buffer;
  try {
    buf = await readFile(file);
  } catch {
    console.log(`- ${row.name}: file missing (${row.logoPath}), skipped`);
    continue;
  }
  const { data, info } = await sharp(buf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const box = opaqueBounds(data, info.width, info.height);
  if (!box) {
    console.log(`- ${row.name}: no transparent margin, unchanged`);
    continue;
  }
  const margins = `top ${box.top}, bottom ${info.height - box.top - box.height}, left ${box.left}, right ${info.width - box.left - box.width} px`;
  if (dryRun) {
    console.log(`~ ${row.name}: would trim (${margins})`);
    continue;
  }
  const next = await savePhotoBuffer(buf, {
    maxEdgePx: LOGO_MAX_EDGE_PX,
    trimTransparent: true,
  });
  update.run(next, row.id);
  trimmed += 1;
  console.log(`✓ ${row.name}: trimmed (${margins}) → ${next}`);
}
db.close();
console.log(
  dryRun
    ? `dry run: ${rows.length} logos checked`
    : `${trimmed} of ${rows.length} logos trimmed`,
);
