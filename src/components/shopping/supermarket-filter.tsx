"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { storesWithItems } from "@/lib/shopping/stores-with-items";
import {
  LOGO_SCALE_DEFAULT,
  LOGO_SCALE_FULL,
  LOGO_SCALE_MAX,
  LOGO_SCALE_MIN,
  storePillColors,
} from "@/lib/shopping/store-colors";
import type { SupermarketSummary } from "./shopping-list-view";

type Props = {
  value: number | null;
  supermarkets: SupermarketSummary[];
  /** Per-supermarket count of still-needed items that store carries. */
  neededCounts: Map<number, number>;
  /** Per-supermarket count of those already bought there before; ranks the
   *  strip (see `countNeededAndProven`). */
  provenCounts: Map<number, number>;
  onChange: (id: number | null) => void;
};

/**
 * Horizontally scrolling strip of store logos (or name pills for stores
 * without one), each with a badge counting what is left to buy there. Tapping
 * a store filters the list to it; tapping it again, or the ✕, clears it.
 */
export function SupermarketFilter({
  value,
  supermarkets,
  neededCounts,
  provenCounts,
  onChange,
}: Props) {
  const stores = React.useMemo(
    () => storesWithItems(supermarkets, neededCounts, value, provenCounts),
    [supermarkets, neededCounts, value, provenCounts],
  );

  if (stores.length === 0 && value == null) return null;

  return (
    <div className="flex min-w-0 items-center gap-1">
      <div
        role="radiogroup"
        aria-label="Supermarkt"
        // Padding keeps the corner badges inside the scroll box (overflow-x
        // clips vertically too).
        className="-my-1 flex min-w-0 flex-1 items-center gap-3 overflow-x-auto py-2 pl-1.5 pr-2 [scrollbar-width:none]"
      >
        {stores.map((s) => (
          <StoreChip
            key={s.id}
            store={s}
            count={s.count}
            selected={s.id === value}
            onClick={() => onChange(s.id === value ? null : s.id)}
          />
        ))}
      </div>
      {value != null ? (
        <Button
          variant="ghost"
          size="sm"
          className="w-9 shrink-0 px-0"
          onClick={() => onChange(null)}
          aria-label="Supermarkt-Filter zurücksetzen"
          title="Supermarkt-Filter zurücksetzen"
        >
          <X className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}

function StoreChip({
  store,
  count,
  selected,
  onClick,
}: {
  store: SupermarketSummary;
  count: number;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={`${storeLabel(store)} (${count} Artikel)`}
      title={storeLabel(store)}
      onClick={onClick}
      className="relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
    >
      <StoreMark store={store} selected={selected} />
      <span
        aria-hidden="true"
        className={cn(
          "absolute -right-2 -top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[var(--color-bg)] px-1 text-[0.6875rem] font-semibold leading-none tabular-nums",
          selected
            ? "bg-[var(--color-accent)] text-[var(--color-accent-fg)]"
            : "bg-[var(--color-fg)] text-[var(--color-bg)]",
        )}
      >
        {count}
      </span>
    </button>
  );
}

/** "Name – Untertitel" for tooltips and screen readers. */
export function storeLabel(store: Pick<SupermarketSummary, "name" | "subtitle">): string {
  const sub = store.subtitle?.trim();
  return sub ? `${store.name} – ${sub}` : store.name;
}

/**
 * A store as a filled pill: its logo, or — without one — its name, with the
 * optional subtitle as a small line along the bottom. The fill and text color
 * come from the store (`bgColor`/`textColor`), so the subtitle reads on the
 * fill no matter what colors the logo itself uses. `size="lg"` is the bigger
 * variant the done screen uses.
 */
export function StoreMark({
  store,
  selected = false,
  size = "md",
}: {
  store: Pick<
    SupermarketSummary,
    "name" | "logoPath" | "subtitle" | "bgColor" | "textColor" | "logoScale"
  >;
  selected?: boolean;
  size?: "md" | "lg";
}) {
  const { background, color, themed } = storePillColors(store);
  const lg = size === "lg";
  const subtitle = store.subtitle?.trim() || null;
  const frame = (minWidth: boolean, bordered = true) => cn(
    "relative flex flex-col items-center justify-center whitespace-nowrap rounded-full",
    lg ? "h-16" : "h-11",
    minWidth && (lg ? "min-w-28" : "min-w-16"),
    bordered &&
      (themed ? "border border-[var(--color-border)]" : "border border-black/10"),
    selected &&
      "ring-2 ring-[var(--color-accent)] ring-offset-2 ring-offset-[var(--color-bg)]",
  );
  const subtitleText = cn(
    "max-w-full truncate font-medium leading-none",
    lg ? "text-xs" : "text-[0.625rem]",
  );

  if (!store.logoPath) {
    return (
      <span
        style={{ background, color }}
        className={cn(frame(true), "gap-0.5", lg ? "px-6" : "px-3.5")}
      >
        <span className={cn("font-medium leading-tight", lg ? "text-base" : "text-sm")}>
          {store.name}
        </span>
        {subtitle ? <span className={cn(subtitleText, "opacity-80")}>{subtitle}</span> : null}
      </span>
    );
  }

  // Logo pill: fixed height, width from the logo's aspect ratio — an
  // invisible copy of the image sizes it. The logo itself is the background,
  // centered and scaled to `logoScale` percent of the pill, so the slider
  // changes only the logo, never the pill (100 % = edge to edge).
  const scale = Math.min(
    Math.max(store.logoScale ?? LOGO_SCALE_DEFAULT, LOGO_SCALE_MIN),
    LOGO_SCALE_MAX,
  );
  const src = `/api/v1/${store.logoPath}`;
  // From 100 % on there is no border (it would show as a thin rim of the
  // pill's fill around the logo) and the logo covers the whole pill; above
  // 100 % it is zoomed in and cropped evenly by the pill.
  const fullBleed = scale >= LOGO_SCALE_FULL;
  const height = (lg ? 64 : 44) - (fullBleed ? 0 : 2);
  return (
    <span
      role="img"
      aria-label={store.name}
      style={{
        // Edge to edge the logo covers the pill; a fill underneath would only
        // bleed through the anti-aliased rounded ends.
        backgroundColor: fullBleed ? "transparent" : background,
        color,
        backgroundImage: `url("${src}")`,
        backgroundRepeat: "no-repeat",
        backgroundPosition: "center",
        // Width as a share of the pill, height by the logo's own aspect ratio:
        // never distorted. Exactly 100 % uses `cover`, so sub-pixel rounding
        // can't leave a hairline of the fill at the edges (it only crops an
        // absurdly wide logo that hit the width cap).
        backgroundSize:
          scale === LOGO_SCALE_FULL ? "cover" : `${scale}% auto`,
      }}
      className={cn(frame(false, !fullBleed), "overflow-hidden")}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        aria-hidden="true"
        draggable={false}
        // Only for the size: inner height, width per the file's aspect ratio
        // (capped for absurdly wide files — see backgroundSize).
        style={{ height, maxWidth: lg ? 290 : 200 }}
        className="invisible block w-auto"
      />
      {subtitle ? (
        // On a band of the pill's fill, so it stays readable over any logo.
        <span
          style={{
            background: `color-mix(in srgb, ${background} 85%, transparent)`,
          }}
          className={cn(
            subtitleText,
            "absolute inset-x-0 bottom-0 px-3 pb-1 pt-0.5 text-center",
          )}
        >
          {subtitle}
        </span>
      ) : null}
    </span>
  );
}
