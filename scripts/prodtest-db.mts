/**
 * Refreshes data/nomly-prodtest.db — the disposable working copy for running
 * dev against real data — from the latest prod dump in data/prod (this
 * checkout's, else the main checkout's). The dump itself stays pristine.
 *
 *   npm run db:prodtest
 *   DATABASE_URL=./data/nomly-prodtest.db npm run dev   # predev migrates it
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const commonDir = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
  encoding: "utf8",
}).trim();
const candidates = [resolve("data/prod/nomly.db"), join(dirname(commonDir), "data/prod/nomly.db")];
const dump = candidates.find((p) => existsSync(p));
if (!dump) {
  console.error(`No prod dump found at ${candidates.join(" or ")}.`);
  console.error("See AGENTS.md for how to pull one.");
  process.exit(1);
}

const target = resolve("data/nomly-prodtest.db");
console.log(`→ refreshing ${target} from ${dump}`);
mkdirSync(dirname(target), { recursive: true });
for (const suffix of ["", "-shm", "-wal"]) rmSync(`${target}${suffix}`, { force: true });
copyFileSync(dump, target);
// A dump pulled with its -wal holds changes not yet checkpointed into the main
// file; take them along, or the copy silently misses them.
if (existsSync(`${dump}-wal`)) copyFileSync(`${dump}-wal`, `${target}-wal`);
