"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { storesWithItems } from "@/lib/shopping/stores-with-items";
import {
  LOGO_PADDING_DEFAULT,
  LOGO_PADDING_MAX,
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
    "name" | "logoPath" | "subtitle" | "bgColor" | "textColor" | "logoPadding"
  >;
  selected?: boolean;
  size?: "md" | "lg";
}) {
  const { background, color, themed } = storePillColors(store);
  const lg = size === "lg";
  const subtitle = store.subtitle?.trim() || null;
  const frame = (minWidth: boolean) => cn(
    "relative flex flex-col items-center justify-center whitespace-nowrap rounded-full border",
    lg ? "h-16" : "h-11",
    minWidth && (lg ? "min-w-28" : "min-w-16"),
    themed ? "border-[var(--color-border)]" : "border-black/10",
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

  // Logo pill: sizes in px so the per-store inset scales with the pill.
  const k = lg ? 64 / 44 : 1;
  const inner = (lg ? 64 : 44) - 2; // inside the 1px border
  const inset =
    Math.min(Math.max(store.logoPadding ?? LOGO_PADDING_DEFAULT, 0), LOGO_PADDING_MAX) * k;
  const fullBleed = inset === 0;
  const subtitleH = subtitle && !fullBleed ? lg ? 15 : 12 : 0;
  const logoH = inner - 2 * inset - subtitleH;
  return (
    <span
      style={{ background, color, padding: `${inset}px ${fullBleed ? 0 : inset + 8 * k}px` }}
      // Edge to edge the pill is exactly the logo's size (a square logo
      // makes a circle), so no minimum width.
      className={cn(frame(!fullBleed), "overflow-hidden")}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/v1/${store.logoPath}`}
        alt={store.name}
        draggable={false}
        // Height is fixed, width follows the file's aspect ratio — never
        // cropped. Edge to edge the pill takes the logo's proportions (capped
        // only for absurdly wide files, which then shrink to fit instead).
        style={{
          height: logoH,
          maxWidth: fullBleed ? (lg ? 290 : 200) : lg ? 150 : 96,
        }}
        className="block w-auto object-contain"
      />
      {subtitle ? (
        fullBleed ? (
          // Edge-to-edge logo: the subtitle sits on a band of the pill's fill
          // so it stays readable over any logo.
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
        ) : (
          <span
            style={{ height: subtitleH }}
            className={cn(subtitleText, "flex items-end opacity-80")}
          >
            {subtitle}
          </span>
        )
      ) : null}
    </span>
  );
}
