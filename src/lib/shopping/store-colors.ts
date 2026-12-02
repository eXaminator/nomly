/**
 * Colors for a store's pill in the shopping list's store picker. Unset values
 * fall back to the theme: a logo sits on white (logos are drawn for light
 * backgrounds), a name pill on the card color. Without an explicit text color
 * the text takes whichever of near-black / white reads better on the fill.
 */
export type StoreStyle = {
  logoPath?: string | null;
  bgColor?: string | null;
  textColor?: string | null;
};

const HEX_RE = /^#([0-9a-f]{6})$/i;

/** How large a logo appears in its pill, in percent of the pill (which
 *  always takes the logo's aspect ratio). 100 = edge to edge; above that the
 *  logo is zoomed in and cropped evenly (e.g. to cut a white margin baked
 *  into the file). */
export const LOGO_SCALE_DEFAULT = 70;
export const LOGO_SCALE_MIN = 30;
export const LOGO_SCALE_FULL = 100;
export const LOGO_SCALE_MAX = 200;

/** WCAG relative luminance of a `#rrggbb` color (0 = black, 1 = white). */
export function relativeLuminance(hex: string): number {
  const m = HEX_RE.exec(hex);
  if (!m) return 1;
  const n = parseInt(m[1], 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 0xff) +
    0.7152 * channel((n >> 8) & 0xff) +
    0.0722 * channel(n & 0xff)
  );
}

export const DARK_TEXT = "#1c1917";
export const LIGHT_TEXT = "#ffffff";

/** The text color with the higher contrast ratio on `bg`. */
export function contrastText(bg: string): string {
  const l = relativeLuminance(bg);
  const withWhite = 1.05 / (l + 0.05);
  const withDark = (l + 0.05) / (relativeLuminance(DARK_TEXT) + 0.05);
  return withDark >= withWhite ? DARK_TEXT : LIGHT_TEXT;
}

/** Background + text color to paint a store pill with (CSS values). */
export function storePillColors(style: StoreStyle): {
  background: string;
  color: string;
  /** True when the theme decides the fill (show the usual border then). */
  themed: boolean;
} {
  if (style.bgColor && HEX_RE.test(style.bgColor)) {
    return {
      background: style.bgColor,
      color: style.textColor || contrastText(style.bgColor),
      themed: false,
    };
  }
  if (style.logoPath) {
    return {
      background: "#ffffff",
      color: style.textColor || "#57534e",
      themed: false,
    };
  }
  return {
    background: "var(--color-card)",
    color: style.textColor || "var(--color-fg)",
    themed: true,
  };
}
