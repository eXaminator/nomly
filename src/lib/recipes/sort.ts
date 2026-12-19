/** Recipe-list sort orders, shared by `listRecipes`, `GET /api/v1/recipes`,
 *  the `/rezepte` URL and the planner's filter state. Encoded as
 *  `<key>:<asc|desc>` (the `sort` query param); the default — name A–Z — is
 *  never written, so the canonical URL stays param-free. */

export const RECIPE_SORT_KEYS = [
  "name",
  "created",
  "updated",
  "time",
  "cooked",
] as const;

export type RecipeSortKey = (typeof RECIPE_SORT_KEYS)[number];
export type RecipeSortDir = "asc" | "desc";
export type RecipeSort = { key: RecipeSortKey; dir: RecipeSortDir };

export const DEFAULT_RECIPE_SORT: RecipeSort = { key: "name", dir: "asc" };

type SortMeta = {
  label: string;
  /** Direction picked when the user switches to this key. */
  defaultDir: RecipeSortDir;
  /** What each direction means, for the direction toggle's title. */
  dirLabel: Record<RecipeSortDir, string>;
};

export const RECIPE_SORT_META: Record<RecipeSortKey, SortMeta> = {
  name: {
    label: "Name",
    defaultDir: "asc",
    dirLabel: { asc: "A–Z", desc: "Z–A" },
  },
  created: {
    label: "Hinzugefügt",
    defaultDir: "desc",
    dirLabel: { asc: "Älteste zuerst", desc: "Neueste zuerst" },
  },
  updated: {
    label: "Bearbeitet",
    defaultDir: "desc",
    dirLabel: {
      asc: "Am längsten unverändert zuerst",
      desc: "Zuletzt bearbeitet zuerst",
    },
  },
  time: {
    label: "Zubereitungszeit",
    defaultDir: "asc",
    dirLabel: { asc: "Kürzeste zuerst", desc: "Längste zuerst" },
  },
  cooked: {
    label: "Zuletzt gekocht",
    defaultDir: "asc",
    dirLabel: {
      asc: "Am längsten her zuerst",
      desc: "Zuletzt gekocht zuerst",
    },
  },
};

function isSortKey(s: string): s is RecipeSortKey {
  return (RECIPE_SORT_KEYS as readonly string[]).includes(s);
}

/** Parse the `sort` param; anything malformed falls back to the default. */
export function parseRecipeSort(raw: string | null | undefined): RecipeSort {
  if (!raw) return DEFAULT_RECIPE_SORT;
  const [key, dir] = raw.split(":");
  if (!key || !isSortKey(key)) return DEFAULT_RECIPE_SORT;
  if (dir !== "asc" && dir !== "desc") {
    return { key, dir: RECIPE_SORT_META[key].defaultDir };
  }
  return { key, dir };
}

export function isDefaultRecipeSort(s: RecipeSort): boolean {
  return s.key === DEFAULT_RECIPE_SORT.key && s.dir === DEFAULT_RECIPE_SORT.dir;
}

/** `<key>:<dir>` — the value of the `sort` param. */
export function encodeRecipeSort(s: RecipeSort): string {
  return `${s.key}:${s.dir}`;
}

export type SortableRecipe = {
  title: string;
  createdAt: number;
  updatedAt: number;
  prepTimeMin: number | null;
  cookTimeMin: number | null;
  /** ISO date of the most recent cook day, null when never cooked. Only
   *  needed for the `cooked` sort. */
  lastCooked?: string | null;
};

/** Total time, or null when the recipe gives neither prep nor cook time —
 *  those sort last in either direction (unknown isn't "quick"). */
function totalTime(r: SortableRecipe): number | null {
  if (r.prepTimeMin == null && r.cookTimeMin == null) return null;
  return (r.prepTimeMin ?? 0) + (r.cookTimeMin ?? 0);
}

function byTitle(a: SortableRecipe, b: SortableRecipe): number {
  return a.title.localeCompare(b.title, "de");
}

/**
 * Comparator for the given sort. Ties (and the secondary order everywhere)
 * fall back to the title A–Z. Never-cooked recipes count as cooked longest
 * ago — the "what haven't we had in a while" view lists them first.
 */
export function compareRecipes(
  sort: RecipeSort,
): (a: SortableRecipe, b: SortableRecipe) => number {
  const sign = sort.dir === "asc" ? 1 : -1;
  switch (sort.key) {
    case "name":
      return (a, b) => sign * byTitle(a, b);
    case "created":
      return (a, b) => sign * (a.createdAt - b.createdAt) || byTitle(a, b);
    case "updated":
      return (a, b) => sign * (a.updatedAt - b.updatedAt) || byTitle(a, b);
    case "time":
      return (a, b) => {
        const ta = totalTime(a);
        const tb = totalTime(b);
        if (ta == null || tb == null) {
          if (ta == null && tb == null) return byTitle(a, b);
          return ta == null ? 1 : -1;
        }
        return sign * (ta - tb) || byTitle(a, b);
      };
    case "cooked":
      return (a, b) => {
        const ca = a.lastCooked ?? "";
        const cb = b.lastCooked ?? "";
        return sign * (ca < cb ? -1 : ca > cb ? 1 : 0) || byTitle(a, b);
      };
  }
}
