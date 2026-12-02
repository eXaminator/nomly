"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { storesWithItems } from "@/lib/shopping/stores-with-items";
import type { SupermarketSummary } from "./shopping-list-view";

type Props = {
  value: number | null;
  supermarkets: SupermarketSummary[];
  /** Per-supermarket count of still-needed items that store carries. */
  neededCounts: Map<number, number>;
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
  onChange,
}: Props) {
  const stores = React.useMemo(
    () => storesWithItems(supermarkets, neededCounts, value),
    [supermarkets, neededCounts, value],
  );

  if (stores.length === 0 && value == null) return null;

  return (
    <div className="flex min-w-0 items-center gap-1">
      <div
        role="radiogroup"
        aria-label="Supermarkt"
        // Padding keeps the corner badges inside the scroll box (overflow-x
        // clips vertically too).
        className="-my-1 flex min-w-0 flex-1 items-center gap-3 overflow-x-auto py-2 pl-0.5 pr-2 [scrollbar-width:none]"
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
      aria-label={`${store.name} (${count} Artikel)`}
      title={store.name}
      onClick={onClick}
      className="relative shrink-0 rounded-[var(--radius)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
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

/**
 * A store's logo on a white tile, or — without a logo — a pill with its name.
 * `size="lg"` is the bigger variant the done screen uses.
 */
export function StoreMark({
  store,
  selected = false,
  size = "md",
}: {
  store: Pick<SupermarketSummary, "name" | "logoPath">;
  selected?: boolean;
  size?: "md" | "lg";
}) {
  const ring = selected
    ? "border-[var(--color-accent)] ring-2 ring-[var(--color-accent)]"
    : "border-[var(--color-border)]";
  if (store.logoPath) {
    return (
      <span
        className={cn(
          "flex items-center justify-center rounded-[var(--radius)] border bg-white",
          size === "lg" ? "h-14 w-28 p-2" : "h-10 w-16 p-1",
          ring,
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/v1/${store.logoPath}`}
          alt={store.name}
          className="max-h-full max-w-full object-contain"
          draggable={false}
        />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex items-center whitespace-nowrap rounded-full border font-medium",
        size === "lg" ? "h-14 px-6 text-base" : "h-10 px-4 text-sm",
        selected
          ? "bg-[color-mix(in_srgb,var(--color-accent),transparent_88%)] text-[var(--color-fg)]"
          : "bg-[var(--color-card)] text-[var(--color-fg)]",
        ring,
      )}
    >
      {store.name}
    </span>
  );
}
