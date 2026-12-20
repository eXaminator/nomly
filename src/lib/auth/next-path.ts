/**
 * The in-app path to return to after login — only a same-origin absolute path,
 * never `//host` or a full URL, so `?next=` can't be turned into an open
 * redirect.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return "/";
  }
  return raw;
}
