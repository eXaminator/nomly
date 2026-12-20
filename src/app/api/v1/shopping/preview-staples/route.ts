import { NextResponse } from "next/server";
import { previewStapleGroups } from "@/lib/staples/preview";
import { getPlannerSettings } from "@/lib/settings/planner";

/**
 * Every staple group with its items. Each item carries its buying cadence
 * ("due" within the planner's visible days, "later", or "unknown"); groups
 * with `filterByCadence` offer only due/unknown items by default.
 */
export async function GET() {
  const { daysVisible } = getPlannerSettings();
  return NextResponse.json({
    withinDays: daysVisible,
    groups: previewStapleGroups(daysVisible),
  });
}
