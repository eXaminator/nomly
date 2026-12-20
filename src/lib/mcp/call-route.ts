/**
 * Run an existing API route handler in-process, the way the MCP tools reach
 * nomly's functionality: same validation, same realtime broadcast, same error
 * codes as the UI — without an HTTP hop or a second auth pass. The caller is
 * already inside `runAsPrincipal`, so handlers that ask `getCurrentUser()` act
 * for the token's user.
 */

type RouteContext<P> = { params: Promise<P> };

/** A route handler as exported from a `route.ts`, with or without params. */
export type RouteHandler<P extends Record<string, string> = Record<string, string>> =
  | ((request: Request) => Promise<Response> | Response)
  | ((request: Request, ctx: RouteContext<P>) => Promise<Response> | Response);

export type RouteCall<P extends Record<string, string>> = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** The route's path, for the request URL only (e.g. `/api/v1/shopping`). */
  path: string;
  params?: P;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
};

export type RouteResult = { status: number; ok: boolean; data: unknown };

export async function callRoute<P extends Record<string, string>>(
  handler: RouteHandler<P>,
  call: RouteCall<P>,
): Promise<RouteResult> {
  const url = new URL(call.path, "http://nomly.internal");
  for (const [k, v] of Object.entries(call.query ?? {})) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  const request = new Request(url, {
    method: call.method,
    ...(call.body !== undefined
      ? { body: JSON.stringify(call.body), headers: { "content-type": "application/json" } }
      : {}),
  });
  const response = await (
    handler as (req: Request, ctx: RouteContext<P>) => Promise<Response> | Response
  )(request, { params: Promise.resolve((call.params ?? {}) as P) });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: response.status, ok: response.ok, data };
}
