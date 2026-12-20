import { describe, expect, it } from "vitest";

import {
  defaultAmountPatch,
  type AmountFields,
} from "@/components/settings/staples/default-amount";

const empty: AmountFields = { quantity: "", unitId: "", autoAmount: null };

describe("staple row default amount", () => {
  it("fills 1 ⟨Standard-Einheit⟩ into an empty row", () => {
    expect(defaultAmountPatch(empty, 7)).toEqual({
      quantity: "1",
      unitId: 7,
      autoAmount: { quantity: "1", unitId: 7 },
    });
  });

  it("leaves an empty row alone when the article has no default unit", () => {
    expect(defaultAmountPatch(empty, null)).toBeNull();
  });

  it("replaces its own prefill when the article changes", () => {
    const prefilled = defaultAmountPatch(empty, 7)!;
    expect(defaultAmountPatch(prefilled, 9)).toMatchObject({ quantity: "1", unitId: 9 });
  });

  it("clears its own prefill when the new article has no default unit", () => {
    const prefilled = defaultAmountPatch(empty, 7)!;
    expect(defaultAmountPatch(prefilled, null)).toEqual(empty);
  });

  it("never touches an amount the user typed", () => {
    expect(defaultAmountPatch({ quantity: "2", unitId: 3, autoAmount: null }, 7)).toBeNull();
  });

  it("never touches a prefill the user changed afterwards", () => {
    const prefilled = defaultAmountPatch(empty, 7)!;
    expect(defaultAmountPatch({ ...prefilled, quantity: "3" }, 9)).toBeNull();
    expect(defaultAmountPatch({ ...prefilled, unitId: 4 }, 9)).toBeNull();
  });
});
