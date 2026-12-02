import { describe, expect, it } from "vitest";

import {
  DARK_TEXT,
  LIGHT_TEXT,
  contrastText,
  storePillColors,
} from "@/lib/shopping/store-colors";

describe("contrastText", () => {
  it("puts dark text on light fills and white text on dark ones", () => {
    expect(contrastText("#ffffff")).toBe(DARK_TEXT);
    expect(contrastText("#ffe600")).toBe(DARK_TEXT); // yellow
    expect(contrastText("#000000")).toBe(LIGHT_TEXT);
    expect(contrastText("#cc0000")).toBe(LIGHT_TEXT); // red
    expect(contrastText("#00205b")).toBe(LIGHT_TEXT); // navy
  });
});

describe("storePillColors", () => {
  it("uses the store's fill, with an explicit text color winning over contrast", () => {
    expect(storePillColors({ bgColor: "#cc0000" })).toEqual({
      background: "#cc0000",
      color: LIGHT_TEXT,
      themed: false,
    });
    expect(storePillColors({ bgColor: "#cc0000", textColor: "#ffe600" }).color).toBe("#ffe600");
  });

  it("puts a logo on white without a fill", () => {
    expect(storePillColors({ logoPath: "photos/x.webp" }).background).toBe("#ffffff");
  });

  it("leaves a plain name pill to the theme", () => {
    expect(storePillColors({})).toEqual({
      background: "var(--color-card)",
      color: "var(--color-fg)",
      themed: true,
    });
  });
});
