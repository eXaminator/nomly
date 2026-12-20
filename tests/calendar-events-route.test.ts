import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const tempDir = mkdtempSync(join(tmpdir(), "nomly-cal-events-"));
process.env.DATABASE_URL = join(tempDir, "test.db");

{
  const sqlite = new Database(process.env.DATABASE_URL);
  migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" });
  sqlite.close();
}

afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//
BEGIN:VEVENT
UID:allday@test
DTSTAMP:20260520T120000Z
DTSTART;VALUE=DATE:20260527
DTEND;VALUE=DATE:20260528
SUMMARY:Holiday
END:VEVENT
END:VCALENDAR
`;

function get(query: string) {
  return import("@/app/api/v1/calendar-events/route").then(({ GET }) =>
    GET(new Request(`http://test/api/v1/calendar-events${query}`)),
  );
}

describe("GET /api/v1/calendar-events", () => {
  it("returns the enabled feeds' events in the range, bucketed by date", async () => {
    const { db } = await import("@/db");
    const { icalFeed } = await import("@/db/schema");
    db.insert(icalFeed)
      .values({
        name: "Familie",
        url: "https://example.com/f.ics",
        color: "#ff0000",
        rawIcs: ICS,
        // Fresh, so no background refresh reaches for the network.
        rawIcsFetchedAt: Math.floor(Date.now() / 1000),
      })
      .run();

    const res = await get("?from=2026-05-25&to=2026-05-31");
    expect(res.status).toBe(200);
    const { events } = (await res.json()) as {
      events: Record<string, Array<{ title: string; feedName: string; allDay: boolean }>>;
    };
    expect(events["2026-05-27"]).toEqual([
      expect.objectContaining({ title: "Holiday", feedName: "Familie", allDay: true }),
    ]);
  });

  it("rejects a missing, malformed or inverted range", async () => {
    expect((await get("")).status).toBe(400);
    expect((await get("?from=2026-05-25&to=morgen")).status).toBe(400);
    expect((await get("?from=2026-05-31&to=2026-05-25")).status).toBe(400);
  });
});
