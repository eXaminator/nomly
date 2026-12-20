/** What each OAuth scope lets an MCP client do, phrased for the consent page. */
export const SCOPE_LABELS: Record<string, string> = {
  openid: "Erkennen, wer du bist",
  profile: "Deinen Namen sehen",
  email: "Deine E-Mail-Adresse sehen",
  offline_access: "Verbunden bleiben, ohne dass du dich jedes Mal neu anmeldest",
  "nomly:read": "Rezepte, Wochenplan, Einkaufsliste und Einstellungen lesen",
  "nomly:write": "Rezepte, Wochenplan, Einkaufsliste, Standards und Stammdaten ändern",
  "nomly:admin": "Benutzer und API-Tokens verwalten",
};

/** The scopes of a space-separated `scope` string, in a stable order. */
export function scopeList(scope: string | null | undefined): string[] {
  const requested = new Set((scope ?? "").split(" ").filter(Boolean));
  const known = Object.keys(SCOPE_LABELS).filter((s) => requested.has(s));
  const unknown = [...requested].filter((s) => !(s in SCOPE_LABELS));
  return [...known, ...unknown];
}
