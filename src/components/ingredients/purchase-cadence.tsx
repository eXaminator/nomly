"use client";

import * as React from "react";
import type { IngredientPurchaseStats } from "@/lib/ingredients/purchase-stats";
import type {
  PurchaseHistory,
  PurchaseHistoryEntry,
  PurchaseSource,
} from "@/lib/ingredients/purchase-history";
import {
  formatLastPurchasedRelative,
  formatPurchaseDate,
} from "@/lib/ingredients/purchase-stats-format";

const numFmt = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

/** Days, rounded to whole days from 10 on, one decimal below. */
export function formatDays(days: number): string {
  return numFmt.format(days >= 10 ? Math.round(days) : Math.round(days * 10) / 10);
}

// The list rows share one fixed log scale so a weekly and a monthly article
// read at a glance and rows compare with each other. Gaps beyond half a year
// pin to the right edge.
const SCALE_MIN = 1;
const SCALE_MAX = 180;
const GRID_DAYS = [7, 30, 90];

/** Position on the shared scale in percent, rounded to 0.01 — the server and
 *  the browser serialize long floats differently (hydration mismatch). */
function scalePct(days: number): number {
  const d = Math.min(Math.max(days, SCALE_MIN), SCALE_MAX);
  const pos = (Math.log(d) - Math.log(SCALE_MIN)) / (Math.log(SCALE_MAX) - Math.log(SCALE_MIN));
  return Math.round(pos * 10000) / 100;
}

function cadenceTitle(stats: IngredientPurchaseStats): string {
  if (stats.averageIntervalDays == null) return "";
  return (
    `Im Schnitt alle ${formatDays(stats.averageIntervalDays)} Tage · ` +
    `kürzester Abstand ${formatDays(stats.minIntervalDays ?? 0)}, ` +
    `längster ${formatDays(stats.maxIntervalDays ?? 0)} Tage · ` +
    `${stats.purchaseCount} Käufe`
  );
}

/** Horizontal anchor for a label at `pct` on the bar. The label shifts by the
 *  same share of its own width — left-aligned at 0 %, centered at 50 %,
 *  right-aligned at 100 % — so it stays over its point and never sticks out. */
function labelStyle(pct: number): React.CSSProperties {
  return { left: `${pct}%`, transform: `translateX(-${pct}%)` };
}

/**
 * Compact buying-cadence readout for a list row: a range bar from the
 * shortest to the longest gap with a dot at the average, on a shared log
 * scale (faint ticks at 1 Woche / 1 Monat / 3 Monate). The values sit on the
 * chart itself — "Ø 7" above the dot, the shortest and longest gap under the
 * ends of the span — so the column stays as narrow as the bar. Renders
 * nothing until an average exists (3 purchase days).
 */
export function CadenceRange({ stats }: { stats: IngredientPurchaseStats }) {
  const avg = stats.averageIntervalDays;
  const min = stats.minIntervalDays;
  const max = stats.maxIntervalDays;
  if (avg == null || min == null || max == null) return null;
  const left = scalePct(min);
  const right = scalePct(max);
  const dot = scalePct(avg);
  // Too narrow a span for two labels under its ends: one "2–4" under its middle.
  const splitRange = right - left >= 28;
  return (
    <span
      className="relative block w-28 text-[0.6875rem] leading-none tabular-nums"
      title={cadenceTitle(stats)}
    >
      <span className="sr-only">
        Im Schnitt alle {formatDays(avg)} Tage, zwischen {formatDays(min)} und{" "}
        {formatDays(max)} Tagen
      </span>
      <span aria-hidden className="relative block h-3">
        <span className="absolute top-0 whitespace-nowrap" style={labelStyle(dot)}>
          Ø {formatDays(avg)} T.
        </span>
      </span>
      <span aria-hidden className="relative my-0.5 block h-3">
        {/* baseline + scale ticks, recessive */}
        <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[var(--color-border)]" />
        {GRID_DAYS.map((d) => (
          <span
            key={d}
            className="absolute top-0.5 bottom-0.5 w-px bg-[var(--color-border)]"
            style={{ left: `${scalePct(d)}%` }}
          />
        ))}
        {/* the span: shortest → longest gap */}
        <span
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,var(--color-accent),transparent_55%)]"
          style={{ left: `${left}%`, width: `max(${Math.round((right - left) * 100) / 100}%, 0.375rem)` }}
        />
        {/* the average, ringed in the surface color so it reads on the bar */}
        <span
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--color-accent)] ring-2 ring-[var(--color-card)]"
          style={{ left: `${dot}%` }}
        />
      </span>
      <span aria-hidden className="relative block h-3 text-[var(--color-muted-fg)]">
        {splitRange ? (
          <>
            <span className="absolute top-0 whitespace-nowrap" style={labelStyle(left)}>
              {formatDays(min)}
            </span>
            <span className="absolute top-0 whitespace-nowrap" style={labelStyle(right)}>
              {formatDays(max)}
            </span>
          </>
        ) : (
          <span
            className="absolute top-0 whitespace-nowrap"
            style={labelStyle(Math.round(((left + right) / 2) * 100) / 100)}
          >
            {formatDays(min)}–{formatDays(max)}
          </span>
        )}
      </span>
    </span>
  );
}

function formatMealDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}.${m}.` : iso;
}

/** One line per source: "Essensplan: Lasagne (12.03.)", "Standard: Wocheneinkauf", "Manuell". */
export function describeSource(s: PurchaseSource): string {
  if (s.kind === "meal") {
    const title = s.recipeTitle ?? "Mahlzeit";
    return s.mealDate ? `Essensplan: ${title} (${formatMealDate(s.mealDate)})` : `Essensplan: ${title}`;
  }
  if (s.kind === "staple") return `Standard: ${s.stapleGroupName ?? "Standardliste"}`;
  return "Manuell";
}

function describeSources(sources: PurchaseSource[]): string {
  return sources.length === 0 ? "Quelle unbekannt" : sources.map(describeSource).join(" · ");
}

/**
 * The gaps between purchase days over time, one bar per gap (oldest left),
 * with the average as a dashed line and the shortest–longest span as a band.
 * Hovering or tapping a bar shows its purchase above the plot.
 */
function GapChart({
  entries,
  stats,
}: {
  entries: PurchaseHistoryEntry[];
  stats: IngredientPurchaseStats;
}) {
  const gaps = entries.filter((e) => e.gapDays != null).reverse();
  const [active, setActive] = React.useState<number | null>(null);
  // Drawn at the container's real pixel width, so labels keep their font
  // size on a phone instead of shrinking with a scaled viewBox.
  const [width, setWidth] = React.useState(360);
  const roRef = React.useRef<ResizeObserver | null>(null);
  const wrapRef = React.useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    roRef.current = ro;
  }, []);
  if (gaps.length === 0 || stats.averageIntervalDays == null) return null;
  const avg = stats.averageIntervalDays;
  const min = stats.minIntervalDays ?? 0;
  const max = stats.maxIntervalDays ?? avg;

  const W = width;
  const H = 140;
  const PAD_L = 34;
  const PAD_R = 6;
  const PAD_T = 8;
  const PAD_B = 6;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const yMax = Math.max(max, avg) * 1.1 || 1;
  const y = (d: number) => PAD_T + plotH - (d / yMax) * plotH;
  const slot = plotW / gaps.length;
  const barW = Math.max(2, Math.min(12, slot - 2));
  const shown = active != null ? gaps[active] : null;

  return (
    <div ref={wrapRef} className="flex flex-col gap-1">
      <p className="min-h-4 text-xs text-[var(--color-muted-fg)]" aria-live="polite">
        {shown ? (
          <>
            <span className="font-medium text-[var(--color-fg)]">
              {formatPurchaseDate(shown.purchasedAt)}
            </span>{" "}
            · {formatDays(shown.gapDays ?? 0)} Tage nach dem vorigen Kauf ·{" "}
            {describeSources(shown.sources)}
          </>
        ) : (
          "Abstand zwischen den Käufen in Tagen — Balken antippen für Details"
        )}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block"
        role="img"
        aria-label={`Abstände zwischen den Käufen: im Schnitt ${formatDays(avg)} Tage, zwischen ${formatDays(min)} und ${formatDays(max)} Tagen`}
        onMouseLeave={() => setActive(null)}
      >
        {/* span band: shortest → longest gap */}
        <rect
          x={PAD_L}
          y={y(max)}
          width={plotW}
          height={Math.max(1, y(min) - y(max))}
          fill="var(--color-accent)"
          opacity={0.1}
        />
        {/* baseline */}
        <line
          x1={PAD_L}
          x2={W - PAD_R}
          y1={y(0)}
          y2={y(0)}
          stroke="var(--color-border)"
        />
        {gaps.map((g, i) => {
          const cx = PAD_L + slot * i + slot / 2;
          const top = y(g.gapDays ?? 0);
          const h = Math.max(1, y(0) - top);
          const r = Math.min(2, barW / 2, h);
          return (
            <g
              key={g.id}
              onMouseEnter={() => setActive(i)}
              onClick={() => setActive(i)}
              style={{ cursor: "pointer" }}
            >
              {/* hit target: the full slot height */}
              <rect x={PAD_L + slot * i} y={PAD_T} width={slot} height={plotH} fill="transparent" />
              <path
                d={`M${cx - barW / 2},${y(0)} V${top + r} Q${cx - barW / 2},${top} ${cx - barW / 2 + r},${top} H${cx + barW / 2 - r} Q${cx + barW / 2},${top} ${cx + barW / 2},${top + r} V${y(0)} Z`}
                fill="var(--color-accent)"
                opacity={active == null || active === i ? 1 : 0.45}
              />
            </g>
          );
        })}
        {/* average */}
        <line
          x1={PAD_L}
          x2={W - PAD_R}
          y1={y(avg)}
          y2={y(avg)}
          stroke="var(--color-fg)"
          strokeWidth={1}
          strokeDasharray="3 3"
          pointerEvents="none"
        />
        <text
          x={PAD_L - 4}
          y={y(avg)}
          textAnchor="end"
          dominantBaseline="middle"
          fontSize={11}
          fill="var(--color-fg)"
        >
          Ø {formatDays(avg)}
        </text>
        {y(min) - y(avg) > 10 ? (
          <text x={PAD_L - 4} y={y(min)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill="var(--color-muted-fg)">
            {formatDays(min)}
          </text>
        ) : null}
        {y(avg) - y(max) > 10 ? (
          <text x={PAD_L - 4} y={y(max)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill="var(--color-muted-fg)">
            {formatDays(max)}
          </text>
        ) : null}
      </svg>
      <div className="flex justify-between pl-8 text-[0.6875rem] text-[var(--color-muted-fg)]">
        <span>{formatPurchaseDate(gaps[0].purchasedAt)}</span>
        <span>{formatPurchaseDate(gaps[gaps.length - 1].purchasedAt)}</span>
      </div>
    </div>
  );
}

/**
 * "Einkaufsstatistik" in the article drawer: last purchase, count, the
 * cadence (average and span) as a chart, and every purchase with where it was
 * bought, by whom and why it was on the list.
 */
export function PurchaseHistoryPanel({
  ingredientId,
  stats,
}: {
  ingredientId: number;
  stats: IngredientPurchaseStats;
}) {
  const [history, setHistory] = React.useState<PurchaseHistory | null>(null);
  const [error, setError] = React.useState(false);

  React.useEffect(() => {
    if (stats.lastPurchasedAt == null) return;
    let cancelled = false;
    fetch(`/api/v1/ingredients/purchases?id=${ingredientId}`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<PurchaseHistory>) : Promise.reject()))
      .then((data) => {
        if (!cancelled) setHistory(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [ingredientId, stats.lastPurchasedAt]);

  if (stats.lastPurchasedAt == null) {
    return (
      <p className="text-xs text-[var(--color-muted-fg)]">
        Noch nie eingekauft. Sobald der Artikel auf einer Einkaufsliste
        abgehakt wird, erscheint hier, wann er zuletzt gekauft wurde.
      </p>
    );
  }

  const s = history?.stats ?? stats;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-[var(--color-muted-fg)]">Zuletzt gekauft</dt>
        <dd>
          {formatPurchaseDate(stats.lastPurchasedAt)}{" "}
          <span className="text-[var(--color-muted-fg)]">
            ({formatLastPurchasedRelative(stats.lastPurchasedAt)})
          </span>
        </dd>
        <dt className="text-[var(--color-muted-fg)]">Gekauft</dt>
        <dd>{s.purchaseCount}×</dd>
        {s.averageIntervalDays != null ? (
          <>
            <dt className="text-[var(--color-muted-fg)]">Im Schnitt</dt>
            <dd>alle {formatDays(s.averageIntervalDays)} Tage</dd>
            <dt className="text-[var(--color-muted-fg)]">Spanne</dt>
            <dd>
              {formatDays(s.minIntervalDays ?? 0)} bis {formatDays(s.maxIntervalDays ?? 0)} Tage
            </dd>
          </>
        ) : (
          <>
            <dt className="text-[var(--color-muted-fg)]">Im Schnitt</dt>
            <dd className="text-[var(--color-muted-fg)]">ab 3 Kauftagen</dd>
          </>
        )}
      </dl>
      {error ? (
        <p className="text-xs text-[var(--color-danger)]">
          Kaufhistorie konnte nicht geladen werden.
        </p>
      ) : history == null ? (
        <p className="text-xs text-[var(--color-muted-fg)]">Lädt Kaufhistorie…</p>
      ) : (
        <>
          <GapChart entries={history.purchases} stats={history.stats} />
          <ul className="flex flex-col divide-y divide-[var(--color-border)] rounded-[var(--radius)] border border-[var(--color-border)] text-sm">
            {history.purchases.map((p) => (
              <li key={p.id} className="flex flex-col gap-0.5 px-3 py-2">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{formatPurchaseDate(p.purchasedAt)}</span>
                  <span className="text-xs tabular-nums text-[var(--color-muted-fg)]">
                    {p.gapDays != null ? `+${formatDays(p.gapDays)} Tage` : null}
                  </span>
                </span>
                <span className="text-xs text-[var(--color-muted-fg)]">
                  {describeSources(p.sources)}
                  {p.supermarketName ? ` · ${p.supermarketName}` : ""}
                  {p.userName ? ` · ${p.userName}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
