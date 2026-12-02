"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { storesWithItems } from "@/lib/shopping/stores-with-items";
import { storePillColors } from "@/lib/shopping/store-colors";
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
    "name" | "logoPath" | "subtitle" | "bgColor" | "textColor"
  >;
  selected?: boolean;
  size?: "md" | "lg";
}) {
  const { background, color, themed } = storePillColors(store);
  const lg = size === "lg";
  const subtitle = store.subtitle?.trim() || null;
  return (
    <span
      style={{ background, color }}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-full border",
        lg ? "h-16 min-w-28 px-6" : "h-11 min-w-16 px-3.5",
        themed ? "border-[var(--color-border)]" : "border-black/10",
        selected &&
          "ring-2 ring-[var(--color-accent)] ring-offset-2 ring-offset-[var(--color-bg)]",
      )}
    >
      {store.logoPath ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/v1/${store.logoPath}`}
          alt={store.name}
          draggable={false}
          className={cn(
            "min-h-0 object-contain",
            lg
              ? subtitle
                ? "max-h-8 max-w-32"
                : "max-h-11 max-w-32"
              : subtitle
                ? "max-h-5 max-w-20"
                : "max-h-7 max-w-20",
          )}
        />
      ) : (
        <span className={cn("font-medium leading-tight", lg ? "text-base" : "text-sm")}>
          {store.name}
        </span>
      )}
      {subtitle ? (
        <span
          className={cn(
            "max-w-full truncate font-medium leading-none opacity-80",
            lg ? "text-xs" : "text-[0.625rem]",
          )}
        >
          {subtitle}
        </span>
      ) : null}
    </span>
  );
}
