"use client";

import {
  ArrowDownWideNarrow,
  ArrowUpDown,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useUrlString } from "@/lib/url-state";
import {
  DEFAULT_RECIPE_SORT,
  encodeRecipeSort,
  isDefaultRecipeSort,
  parseRecipeSort,
  RECIPE_SORT_KEYS,
  RECIPE_SORT_META,
  type RecipeSort as RecipeSortValue,
} from "@/lib/recipes/sort";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Props = {
  /** Controlled value (the planner). Pass BOTH or neither; without them the
   *  control reads/writes the `sort` URL param (the `/rezepte` list). */
  value?: RecipeSortValue;
  onChange?: (next: RecipeSortValue) => void;
};

/**
 * Sort pill for recipe lists: one pill split into the sort field (opens a
 * menu) and a direction toggle. Picking a field switches to that field's
 * natural direction (newest first, shortest first, …); the arrow flips it.
 */
export function RecipeSort({ value, onChange }: Props = {}) {
  const isControlled = value != null && onChange != null;
  // Always called (hooks rules); only used in URL-backed mode.
  const [urlRaw, setUrlRaw] = useUrlString(
    "sort",
    encodeRecipeSort(DEFAULT_RECIPE_SORT),
  );
  const current = isControlled ? value : parseRecipeSort(urlRaw);

  function set(next: RecipeSortValue) {
    if (isControlled) onChange(next);
    else setUrlRaw(encodeRecipeSort(next));
  }

  const meta = RECIPE_SORT_META[current.key];
  const changed = !isDefaultRecipeSort(current);
  const dirLabel = meta.dirLabel[current.dir];
  const DirIcon =
    current.dir === "asc" ? ArrowUpNarrowWide : ArrowDownWideNarrow;

  return (
    <div
      className={cn(
        "inline-flex h-8 items-stretch overflow-hidden rounded-full border text-xs font-medium pointer-coarse:h-10",
        changed
          ? "border-[var(--color-accent)] text-[var(--color-fg)]"
          : "border-[var(--color-border)] text-[var(--color-muted-fg)]",
      )}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Sortierung: ${meta.label}`}
            className="inline-flex items-center gap-1.5 pl-3 pr-2 outline-none transition-colors hover:text-[var(--color-fg)] focus-visible:bg-[var(--color-muted)]"
          >
            <ArrowUpDown className="size-3.5" />
            {meta.label}
            <ChevronDown aria-hidden className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-[13rem]">
          {RECIPE_SORT_KEYS.map((key) => {
            const m = RECIPE_SORT_META[key];
            const active = key === current.key;
            return (
              <DropdownMenuItem
                key={key}
                onSelect={() =>
                  set(active ? current : { key, dir: m.defaultDir })
                }
                className="gap-2"
              >
                <Check
                  aria-hidden
                  className={cn("size-4", active ? "opacity-100" : "opacity-0")}
                />
                {m.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        onClick={() =>
          set({ key: current.key, dir: current.dir === "asc" ? "desc" : "asc" })
        }
        title={`${dirLabel} – Richtung umkehren`}
        aria-label={`Sortierrichtung: ${dirLabel}. Umkehren`}
        className="inline-flex items-center border-l border-[var(--color-border)] px-2 outline-none transition-colors hover:text-[var(--color-fg)] focus-visible:bg-[var(--color-muted)]"
      >
        <DirIcon className="size-3.5" />
      </button>
    </div>
  );
}
