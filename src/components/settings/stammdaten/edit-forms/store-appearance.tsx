"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";

import { StoreMark } from "@/components/shopping/supermarket-filter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  LOGO_SCALE_DEFAULT,
  LOGO_SCALE_FULL,
  LOGO_SCALE_MAX,
  LOGO_SCALE_MIN,
  storePillColors,
} from "@/lib/shopping/store-colors";

export type StoreAppearanceValue = {
  subtitle: string;
  bgColor: string | null;
  textColor: string | null;
  /** Percent; null → LOGO_SCALE_DEFAULT. */
  logoScale: number | null;
};

type Props = {
  name: string;
  logoPath: string | null;
  value: StoreAppearanceValue;
  onChange: (next: StoreAppearanceValue) => void;
};

/**
 * Subtitle + pill colors of a store, with a live preview of how it shows up in
 * the shopping list's store strip and on the done screen.
 */
export function StoreAppearance({ name, logoPath, value, onChange }: Props) {
  const store = {
    name: name.trim() || "Supermarkt",
    logoPath,
    subtitle: value.subtitle,
    bgColor: value.bgColor,
    textColor: value.textColor,
    logoScale: value.logoScale,
  };
  const scale = value.logoScale ?? LOGO_SCALE_DEFAULT;
  // What the pickers show while a color is still "automatic".
  const effective = storePillColors(store);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="supermarket-subtitle">Untertitel (optional)</Label>
        <Input
          id="supermarket-subtitle"
          value={value.subtitle}
          maxLength={40}
          onChange={(e) => onChange({ ...value, subtitle: e.target.value })}
          placeholder="z. B. Bahnhof oder Innenstadt"
        />
      </div>

      <div className="flex flex-wrap gap-4">
        <ColorField
          id="supermarket-bg"
          label="Hintergrundfarbe"
          value={value.bgColor}
          shown={effective.background}
          autoLabel={logoPath ? "Weiß" : "Standard"}
          onChange={(bgColor) => onChange({ ...value, bgColor })}
        />
        <ColorField
          id="supermarket-text"
          label="Textfarbe"
          value={value.textColor}
          shown={effective.color}
          autoLabel="Automatisch"
          onChange={(textColor) => onChange({ ...value, textColor })}
        />
      </div>

      {logoPath ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="supermarket-logo-scale">
            Logo-Größe:{" "}
            {scale === LOGO_SCALE_FULL
              ? "randlos"
              : scale > LOGO_SCALE_FULL
                ? `${scale} % (Rand beschnitten)`
                : `${scale} %`}
          </Label>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[var(--color-muted-fg)]">klein</span>
            <input
              id="supermarket-logo-scale"
              type="range"
              min={LOGO_SCALE_MIN}
              max={LOGO_SCALE_MAX}
              step={1}
              list="supermarket-logo-scale-marks"
              value={scale}
              onChange={(e) =>
                onChange({ ...value, logoScale: Number(e.target.value) })
              }
              className="min-w-0 flex-1 accent-[var(--color-accent)]"
            />
            {/* Tick at 100 % (edge to edge), so it's easy to land on. */}
            <datalist id="supermarket-logo-scale-marks">
              <option value={LOGO_SCALE_FULL} />
            </datalist>
            <span className="text-xs text-[var(--color-muted-fg)]">groß</span>
            {value.logoScale != null &&
            value.logoScale !== LOGO_SCALE_DEFAULT ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onChange({ ...value, logoScale: null })}
                title="Zurück auf Standard"
              >
                <RotateCcw className="size-4" />
                Standard
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-[var(--color-muted-fg)]">
            Die Pille hat immer das Seitenverhältnis des Logos; der Regler
            ändert nur, wie groß das Logo darin erscheint. Bei 100 % füllt es
            die ganze Pille, darüber wird es vergrößert und am Rand
            gleichmäßig beschnitten.
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-[var(--color-muted-fg)]">
          Vorschau
        </span>
        <div className="flex flex-wrap items-center gap-6 rounded-[var(--radius)] border border-dashed border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-5">
          <PreviewBadge count={7}>
            <StoreMark store={store} />
          </PreviewBadge>
          <PreviewBadge count={7}>
            <StoreMark store={store} selected />
          </PreviewBadge>
          <PreviewBadge count={7} large>
            <StoreMark store={store} size="lg" />
          </PreviewBadge>
        </div>
      </div>
    </div>
  );
}

function PreviewBadge({
  count,
  large = false,
  children,
}: {
  count: number;
  large?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="relative inline-flex">
      {children}
      <span
        aria-hidden="true"
        className={
          large
            ? "absolute -right-2.5 -top-2.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-[var(--color-bg)] bg-[var(--color-accent)] px-1.5 text-xs font-semibold leading-none text-[var(--color-accent-fg)] tabular-nums"
            : "absolute -right-2 -top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[var(--color-bg)] bg-[var(--color-fg)] px-1 text-[0.6875rem] font-semibold leading-none text-[var(--color-bg)] tabular-nums"
        }
      >
        {count}
      </span>
    </span>
  );
}

/** `<input type="color">` that can also be left on "automatic" (null). */
function ColorField({
  id,
  label,
  value,
  shown,
  autoLabel,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  /** The color actually used right now (for the swatch when automatic). */
  shown: string;
  autoLabel: string;
  onChange: (next: string | null) => void;
}) {
  // A native color input needs a hex value; theme variables can't seed it.
  const pickerValue = value ?? (shown.startsWith("#") ? shown : "#ffffff");
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          value={pickerValue}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-12 cursor-pointer rounded-[var(--radius)] border border-[var(--color-border)] bg-transparent p-0.5"
        />
        {value ? (
          <>
            <span className="font-mono text-xs text-[var(--color-muted-fg)]">
              {value}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange(null)}
              title={`Zurück auf ${autoLabel}`}
            >
              <RotateCcw className="size-4" />
              {autoLabel}
            </Button>
          </>
        ) : (
          <span className="text-xs text-[var(--color-muted-fg)]">
            {autoLabel}
          </span>
        )}
      </div>
    </div>
  );
}
