/**
 * Amount prefill for staple rows: picking an article fills "1 ⟨Standard-
 * Einheit⟩" into a row without an amount. The prefill is remembered on the row
 * (`autoAmount`) so a later re-pick — typing "Hafer" auto-selects Hafer, then
 * "Hafermilch" switches the article — replaces it, while an amount the user
 * typed or changed is never touched.
 */

export type AmountFields = {
  quantity: string;
  unitId: number | "";
  /** What the last prefill wrote; null once nothing was prefilled. */
  autoAmount: { quantity: string; unitId: number | "" } | null;
};

/** True while the row's amount is empty or still exactly the last prefill. */
export function amountIsReplaceable(row: AmountFields): boolean {
  if (row.quantity.trim() === "" && row.unitId === "") return true;
  return (
    row.autoAmount != null &&
    row.autoAmount.quantity === row.quantity &&
    row.autoAmount.unitId === row.unitId
  );
}

/**
 * The amount patch for a row whose article is now one with `defaultUnitId`
 * (null = the article has no default unit, or no article is picked): "1" plus
 * that unit, or empty again when a previous prefill no longer applies. Returns
 * null when the row's amount is the user's own and must stay.
 */
export function defaultAmountPatch(
  row: AmountFields,
  defaultUnitId: number | null,
): AmountFields | null {
  if (!amountIsReplaceable(row)) return null;
  if (defaultUnitId == null) {
    // Only an earlier prefill needs undoing; an empty amount stays empty.
    return row.autoAmount ? { quantity: "", unitId: "", autoAmount: null } : null;
  }
  const amount = { quantity: "1", unitId: defaultUnitId };
  return { ...amount, autoAmount: amount };
}
