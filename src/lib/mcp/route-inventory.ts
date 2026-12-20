import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/**
 * Every `METHOD /path` the v1 API serves, read from the route files
 * (`src/app/api/v1/**\/route.ts`), with dynamic segments as `[id]`.
 */
export function apiEndpoints(root = "src/app/api/v1"): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.ts") {
        const source = readFileSync(full, "utf8");
        const path = "/" + relative(root, dir).split(sep).join("/");
        for (const m of METHODS) {
          const exported = new RegExp(
            `export\\s+(async\\s+)?function\\s+${m}\\b|export\\s+const\\s+${m}\\b|export\\s+\\{[^}]*\\b${m}\\b[^}]*\\}`,
          ).test(source);
          if (exported) out.push(`${m} ${path === "/" ? "" : path}`.replace(/\/$/, ""));
        }
      }
    }
  };
  walk(root);
  return out.sort();
}
