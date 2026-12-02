"use client";

import { PartyPopper } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SupermarketSummary } from "@/lib/shopping/group-items";
import { StoreMark, storeLabel } from "./supermarket-filter";

export type NextStop = Pick<
  SupermarketSummary,
  "id" | "name" | "logoPath" | "subtitle" | "bgColor" | "textColor"
> & {
  count: number;
};

type Props = {
  /** Number of checked items, used to offer a jump to the Erledigt tab. */
  checkedCount: number;
  /** Stores that still have unchecked items (none → everything is bought). */
  nextStops: NextStop[];
  onShowChecked: () => void;
  /** Switch the supermarket filter to the picked store. */
  onPickStore: (supermarketId: number) => void;
};

/**
 * Celebratory state shown on the "Offen" tab when nothing is left to buy at the
 * current store. When other stores still have items, their logos stack up
 * below as a nudge to go shopping there too; when nothing is left anywhere,
 * it's a plain "all done". Distinct from the dashed-border "Noch keine
 * Artikel" hint, which means the list was never populated.
 */
export function ShoppingDoneState({
  checkedCount,
  nextStops,
  onShowChecked,
  onPickStore,
}: Props) {
  const hasNextStops = nextStops.length > 0;

  return (
    <div className="flex flex-col items-center gap-5 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-card)] px-6 py-14 text-center">
      <span className="flex size-28 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-accent),transparent_85%)] text-[var(--color-accent)]">
        <PartyPopper className="size-14" strokeWidth={1.75} />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">
          {hasNextStops ? "Hier bist du fertig!" : "Alles erledigt!"}
        </h2>
        <p className="text-sm text-[var(--color-muted-fg)]">
          {hasNextStops
            ? "In diesem Supermarkt ist alles abgehakt."
            : "Du hast alles abgehakt. Zeit zum Auschecken."}
        </p>
      </div>

      {hasNextStops || checkedCount > 0 ? (
        <div className="mt-6 flex w-full max-w-sm flex-col items-center gap-6 border-t border-[var(--color-border)] pt-10">
          {hasNextStops ? (
            <div className="flex flex-col items-center gap-4">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--color-muted-fg)]">
                Noch zu erledigen
              </p>
              <ul className="flex flex-col items-center gap-4">
                {nextStops.map((stop) => (
                  <li key={stop.id}>
                    <button
                      type="button"
                      onClick={() => onPickStore(stop.id)}
                      aria-label={`${storeLabel(stop)}: ${stop.count} Artikel`}
                      title={storeLabel(stop)}
                      className="relative rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
                    >
                      <StoreMark store={stop} size="lg" />
                      <span
                        aria-hidden="true"
                        className="absolute -right-2.5 -top-2.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-[var(--color-card)] bg-[var(--color-accent)] px-1.5 text-xs font-semibold leading-none text-[var(--color-accent-fg)] tabular-nums"
                      >
                        {stop.count}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {checkedCount > 0 ? (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={onShowChecked}
            >
              Erledigte anzeigen
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
