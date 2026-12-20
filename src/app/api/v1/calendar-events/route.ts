import { NextResponse } from "next/server";
import { getEventsForRange } from "@/lib/ical/events";
import { refreshStaleEnabledFeeds } from "@/lib/ical/fetch";
import { isIsoDate } from "@/lib/meal-plans/dates";

/**
 * GET /api/v1/calendar-events?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Events of every enabled iCal feed within [from, to], bucketed by local date —
 * what the planner shows next to the meals. Like the planner page, it kicks off
 * a background refresh of stale feeds; this response still serves the cached
 * calendar data.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!from || !to || !isIsoDate(from) || !isIsoDate(to)) {
    return NextResponse.json(
      { error: "missing or invalid `from`/`to`" },
      { status: 400 },
    );
  }
  if (from > to) {
    return NextResponse.json({ error: "`from` must be ≤ `to`" }, { status: 400 });
  }
  refreshStaleEnabledFeeds();
  return NextResponse.json({ events: getEventsForRange(from, to) });
}
