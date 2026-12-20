"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { IconTooltip } from "@/components/ui/icon-tooltip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RecipeDetail } from "@/components/recipes/recipe-detail";
import { cn } from "@/lib/cn";
import type { RecipeView } from "@/lib/recipes/types";

/** One recipe the preview can show, optionally tied to a planned meal. */
export type RecipePreviewEntry = {
  recipeId: number;
  /** When set, enables the per-ingredient "upcoming uses" affordance, the
   *  chosen-alternative highlighting, and threads the meal id into the
   *  Vollansicht link so the full recipe page inherits the same context. */
  mealPlanId?: number | null;
  /** Date of that meal — lets the reminder note show concrete days/times. */
  mealDate?: string | null;
};

/** What the preview is showing: the list it was opened from (in on-screen
 *  order) and the position in it. ←/→ and the header arrows walk the list. */
export type RecipePreviewState = {
  entries: RecipePreviewEntry[];
  index: number;
};

/**
 * Open a preview on `entry`, using `list` for prev/next navigation. When the
 * entry isn't part of the list (e.g. a reminder whose meal is off-screen) the
 * preview shows just that one recipe.
 */
export function previewFromList(
  entry: RecipePreviewEntry,
  list: RecipePreviewEntry[],
): RecipePreviewState {
  const index = list.findIndex(
    (e) =>
      e.recipeId === entry.recipeId &&
      (e.mealPlanId ?? null) === (entry.mealPlanId ?? null),
  );
  return index >= 0 ? { entries: list, index } : { entries: [entry], index: 0 };
}

type Loaded = RecipeView & { chosenIngredientIds?: number[] };

const entryKey = (e: RecipePreviewEntry) => `${e.recipeId}:${e.mealPlanId ?? "none"}`;

function fetchEntry(e: RecipePreviewEntry): Promise<Loaded> {
  const url =
    e.mealPlanId != null
      ? `/api/v1/recipes/${e.recipeId}?meal=${e.mealPlanId}`
      : `/api/v1/recipes/${e.recipeId}`;
  return fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`Status ${res.status}`);
    return (await res.json()) as Loaded;
  });
}

type Props = {
  preview: RecipePreviewState | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
};

export function RecipePreviewDialog({ preview, onIndexChange, onClose }: Props) {
  const open = preview != null;
  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent
        // Pinned top instead of vertically centred: centred, the top edge (and
        // with it the title bar and arrows) jumped with each recipe's height
        // while stepping through the list. 7.5dvh is where a dialog at its
        // 85dvh maximum sits centred, so tall recipes look the same as before.
        className="sm:top-[7.5dvh] sm:max-w-4xl sm:translate-y-0"
        hideClose
        // Focus the dialog itself rather than its first button — otherwise
        // the "Vorheriges Rezept" tooltip pops open on every open.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        {preview ? (
          <PreviewContent preview={preview} onIndexChange={onIndexChange} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PreviewContent({
  preview,
  onIndexChange,
}: {
  preview: RecipePreviewState;
  onIndexChange: (index: number) => void;
}) {
  const { entries, index } = preview;
  const entry = entries[index];
  const key = entryKey(entry);
  const hasPrev = index > 0;
  const hasNext = index < entries.length - 1;

  // Last successfully loaded recipe. While the next one loads, the previous
  // one stays visible (dimmed) instead of flashing a loading screen.
  const [loaded, setLoaded] = React.useState<{ key: string; data: Loaded } | null>(null);
  const [failed, setFailed] = React.useState<{ key: string; message: string } | null>(null);
  // Bumped after the wrench toggle writes, to reload the reason hint and the
  // flagged lines.
  const [reloadKey, setReloadKey] = React.useState(0);
  // Neighbour prefetches, consumed once — a revisit fetches fresh, so toggles
  // changed meanwhile (favourite, needs-update) never show stale state.
  const prefetched = React.useRef(new Map<string, Promise<Loaded>>());

  React.useEffect(() => {
    let cancelled = false;
    const pending = prefetched.current.get(key) ?? fetchEntry(entry);
    prefetched.current.delete(key);
    pending
      .then((data) => {
        if (cancelled) return;
        setLoaded({ key, data });
        setFailed(null);
        // Warm the neighbours so arrow-stepping feels instant.
        for (const n of [entries[index - 1], entries[index + 1]]) {
          if (!n) continue;
          const nk = entryKey(n);
          if (nk === key || prefetched.current.has(nk)) continue;
          const p = fetchEntry(n);
          p.catch(() => prefetched.current.delete(nk));
          prefetched.current.set(nk, p);
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setFailed({ key, message: e instanceof Error ? e.message : "Fehler beim Laden" });
      });
    return () => {
      cancelled = true;
    };
    // `entry`/`entries` are identified by `key`/`index`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, index, reloadKey]);

  const go = React.useCallback(
    (delta: -1 | 1) => {
      const next = index + delta;
      if (next >= 0 && next < entries.length) onIndexChange(next);
    },
    [index, entries.length, onIndexChange],
  );

  // ←/→ step through the list while the dialog is open — unless the user is
  // typing, a modifier is held, or something inside already handled the key.
  React.useEffect(() => {
    if (entries.length < 2) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (
        t &&
        (t.isContentEditable ||
          t.closest("input, textarea, select, [role='slider'], [role='menu'], [role='listbox']"))
      ) {
        return;
      }
      e.preventDefault();
      go(e.key === "ArrowLeft" ? -1 : 1);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [entries.length, go]);

  // Each newly shown recipe starts at the top. Phones scroll the whole
  // dialog, larger screens only the body.
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const shownKey = loaded?.key;
  React.useEffect(() => {
    // `bodyRef` is a sentinel at the top of the DialogBody scroller.
    const body = bodyRef.current?.parentElement;
    if (!body) return;
    body.scrollTop = 0;
    const dialog = body.closest<HTMLElement>("[role='dialog']");
    if (dialog) dialog.scrollTop = 0;
  }, [shownKey]);

  const error = failed?.key === key ? failed.message : null;
  const isStale = loaded != null && loaded.key !== key;
  const recipe = loaded?.data;
  // The entry the visible recipe belongs to (lags `entry` while loading).
  const shown = entries.find((e) => entryKey(e) === loaded?.key) ?? entry;

  const chosenIngredientIds = React.useMemo(
    () => (recipe?.chosenIngredientIds ? new Set(recipe.chosenIngredientIds) : undefined),
    [recipe],
  );

  const headerTitle = error
    ? "Rezept konnte nicht geladen werden"
    : (recipe?.title ?? "Wird geladen…");
  const fullViewHref = recipe
    ? shown.mealPlanId != null
      ? `/rezepte/${recipe.id}?meal=${shown.mealPlanId}`
      : `/rezepte/${recipe.id}`
    : null;

  // With a photo, it fills the top of the dialog edge to edge and the title
  // bar floats over it on a darkened, blurred band — which then keeps
  // overlaying the content as it scrolls underneath.
  const photo = recipe?.photoPath ? `/api/v1/${recipe.photoPath}` : null;
  const onPhoto = photo != null;
  const barButton = cn("size-9", onPhoto && "text-white hover:bg-white/15");

  return (
    <TooltipProvider>
      {/* Window-style title bar: list navigation left, the recipe title in
          the middle, "Vollansicht" + close at the right edge. Every control
          is the same 36px ghost icon button, so they share one centre line.
          Sticky on phones, where the whole dialog scrolls. Over a photo it is
          taken out of the flow: `fixed` pins it to the dialog in both
          layouts (the phone dialog is the viewport; from sm up the dialog's
          transform makes it the containing block). */}
      <div
        className={cn(
          "z-10 flex shrink-0 items-center gap-1 border-b px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 sm:py-2",
          onPhoto
            ? "fixed inset-x-0 top-0 border-white/10 bg-black/45 text-white backdrop-blur-md"
            : "sticky top-0 border-[var(--color-border)] bg-[var(--color-card)] sm:static",
        )}
      >
        {entries.length > 1 ? (
          <>
            <IconTooltip label="Vorheriges Rezept (←)">
              <Button
                variant="ghost"
                size="icon"
                className={barButton}
                aria-label="Vorheriges Rezept"
                disabled={!hasPrev}
                onClick={() => go(-1)}
              >
                <ChevronLeft />
              </Button>
            </IconTooltip>
            <span
              className={cn(
                "min-w-12 text-center text-sm tabular-nums",
                onPhoto ? "text-white/75" : "text-[var(--color-muted-fg)]",
              )}
              aria-live="polite"
            >
              {index + 1} / {entries.length}
            </span>
            <IconTooltip label="Nächstes Rezept (→)">
              <Button
                variant="ghost"
                size="icon"
                className={barButton}
                aria-label="Nächstes Rezept"
                disabled={!hasNext}
                onClick={() => go(1)}
              >
                <ChevronRight />
              </Button>
            </IconTooltip>
            <span
              className={cn(
                "mx-1 h-5 w-px shrink-0",
                onPhoto ? "bg-white/25" : "bg-[var(--color-border)]",
              )}
              aria-hidden
            />
          </>
        ) : null}
        <DialogTitle
          className={cn(
            "min-w-0 flex-1 truncate text-base leading-9 font-semibold",
            // Without the nav, line the title up with the body's 1.5rem inset.
            entries.length > 1 ? "pl-1" : "pl-3",
            !recipe && !error && "opacity-70",
          )}
          title={headerTitle}
        >
          {headerTitle}
        </DialogTitle>
        {fullViewHref ? (
          <IconTooltip label="Vollansicht">
            <Button asChild variant="ghost" size="icon" className={barButton}>
              <Link href={fullViewHref} aria-label="Vollansicht">
                <Maximize2 />
              </Link>
            </Button>
          </IconTooltip>
        ) : null}
        <IconTooltip label="Schließen">
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className={barButton} aria-label="Schließen">
              <X />
            </Button>
          </DialogClose>
        </IconTooltip>
      </div>
      <DialogBody className={cn("py-6", onPhoto && "pt-0")}>
        <div ref={bodyRef} />
        {photo ? (
          // Full-bleed: cancels the body's side padding.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            alt=""
            className={cn(
              "-mx-6 mb-6 block h-64 w-[calc(100%+3rem)] max-w-none object-cover transition-opacity sm:h-80",
              isStale && "opacity-50",
            )}
          />
        ) : null}
        {error ? (
          <p className="text-sm text-[var(--color-muted-fg)]">{error}</p>
        ) : !recipe ? null : (
          <div
            className={cn("transition-opacity", isStale && "pointer-events-none opacity-50")}
            aria-busy={isStale || undefined}
          >
            <RecipeDetail
              // Remount per recipe so the toggles pick up their new initial state.
              key={loaded.key}
              recipe={recipe}
              mealPlanId={shown.mealPlanId ?? null}
              mealDate={shown.mealDate ?? null}
              chosenIngredientIds={chosenIngredientIds}
              showEdit
              // The title lives in the dialog's title bar.
              showTitle={false}
              showPhoto={false}
              className=""
              onNeedsUpdateChanged={() => setReloadKey((k) => k + 1)}
            />
          </div>
        )}
      </DialogBody>
    </TooltipProvider>
  );
}
