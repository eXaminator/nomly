import { describe, expect, it } from "vitest";
import {
  MAX_TRIPS,
  TRIP_GAP_SECONDS,
  computeLearnedOrder,
  computeWalkOrder,
  hasLearnedOrder,
  type PurchaseRow,
  type WalkCorrection,
} from "@/lib/shopping/learned-order";

let nextId = 1;

/** One trip: ingredient ids checked off a minute apart, starting at `start`. */
function trip(
  start: number,
  ingredientIds: number[],
  categoryOf: (id: number) => number | null = () => null,
): PurchaseRow[] {
  return ingredientIds.map((ingredientId, i) => ({
    id: nextId++,
    ingredientId,
    categoryId: categoryOf(ingredientId),
    purchasedAt: start + i * 60,
  }));
}

/** One trip shopped by several people: [userId, ingredientId] in check-off
 *  order, a minute apart. */
function interleave(start: number, checks: Array<[number, number]>): PurchaseRow[] {
  return checks.map(([userId, ingredientId], i) => ({
    id: nextId++,
    ingredientId,
    categoryId: null,
    purchasedAt: start + i * 60,
    userId: String(userId),
  }));
}

const DAY = 24 * 60 * 60;

function scores(rows: PurchaseRow[]) {
  const order = computeLearnedOrder(rows);
  return {
    ingredient: new Map(order.ingredients.map((e) => [e.ingredientId, e.score])),
    category: new Map(order.categories.map((e) => [e.categoryId, e.score])),
  };
}

function ranking(rows: PurchaseRow[]): number[] {
  const { ingredient } = scores(rows);
  return [...ingredient.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

describe("computeLearnedOrder", () => {
  it("scores one trip by position: first 0, last 1", () => {
    const { ingredient } = scores(trip(0, [1, 2, 3, 4]));
    expect(ingredient.get(1)).toBe(0);
    expect(ingredient.get(2)).toBeCloseTo(1 / 3);
    expect(ingredient.get(3)).toBeCloseTo(2 / 3);
    expect(ingredient.get(4)).toBe(1);
  });

  it("is independent of input order (sorts by time, then row id)", () => {
    const rows = trip(0, [1, 2, 3]);
    expect(ranking([...rows].reverse())).toEqual([1, 2, 3]);
    // Same second: the row id decides.
    const tied: PurchaseRow[] = [
      { id: 11, ingredientId: 2, categoryId: null, purchasedAt: 500 },
      { id: 10, ingredientId: 1, categoryId: null, purchasedAt: 500 },
      { id: 12, ingredientId: 3, categoryId: null, purchasedAt: 500 },
    ];
    expect(ranking(tied)).toEqual([1, 2, 3]);
  });

  it("splits trips at gaps longer than the trip gap, even on the same day", () => {
    // Morning trip A→B→C, afternoon trip C→B→A: positions are relative to each
    // trip, so the afternoon (newest, heavier) wins without the two merging.
    const morning = trip(0, [1, 2, 3]);
    const afternoon = trip(TRIP_GAP_SECONDS + 3600, [3, 2, 1]);
    expect(ranking([...morning, ...afternoon])).toEqual([3, 2, 1]);
  });

  it("keeps the latest position when an ingredient is checked twice in one trip", () => {
    const rows = trip(0, [1, 2, 1, 3]);
    // Deduped to 2, 1, 3.
    expect(ranking(rows)).toEqual([2, 1, 3]);
  });

  it("ignores trips with a single item and emits nothing below the evidence floor", () => {
    expect(hasLearnedOrder(computeLearnedOrder(trip(0, [1])))).toBe(false);
    // A two-item trip is one comparison — below the floor of 2.
    expect(hasLearnedOrder(computeLearnedOrder(trip(0, [1, 2])))).toBe(false);
    expect(hasLearnedOrder(computeLearnedOrder(trip(0, [1, 2, 3])))).toBe(true);
  });

  it("does not let a recent two-item trip overturn a big trip", () => {
    const big = trip(0, [1, 2, 3, 4, 5]);
    const small = trip(DAY, [5, 1]);
    const order = ranking([...big, ...small]);
    expect(order.indexOf(1)).toBeLessThan(order.indexOf(5));
  });

  it("follows an article that moved aisle once recent trips agree", () => {
    const rows: PurchaseRow[] = [];
    for (let d = 0; d < 3; d++) rows.push(...trip(d * DAY, [1, 2, 3])); // 1 first
    for (let d = 3; d < 6; d++) rows.push(...trip(d * DAY, [2, 3, 1])); // 1 last
    const { ingredient } = scores(rows);
    expect(ingredient.get(1)!).toBeGreaterThan(ingredient.get(3)!);
  });

  it("only looks at the newest MAX_TRIPS trips", () => {
    const rows: PurchaseRow[] = [];
    // Old history puts 9 first; it falls entirely outside the window.
    for (let d = 0; d < 5; d++) rows.push(...trip(d * DAY, [9, 1, 2]));
    for (let d = 5; d < 5 + MAX_TRIPS; d++) rows.push(...trip(d * DAY, [1, 2]));
    const { ingredient } = scores(rows);
    expect(ingredient.has(9)).toBe(false);
  });

  it("keeps a faded article between its old neighbours through the pair chain", () => {
    // Five trips ago 2 sat between 1 and 3; it hasn't been bought since.
    const rows = [...trip(0, [1, 2, 3])];
    for (let d = 1; d <= 5; d++) rows.push(...trip(d * DAY, [1, 3, 4, 5]));
    expect(ranking(rows)).toEqual([1, 2, 3, 4, 5]);
  });

  it("chains two partial walks through a single shared pair", () => {
    // An older one-person trip only saw 3 before 4 …
    const solo = trip(0, [3, 4]);
    // … then two people split up: A walks 1→2→3, B walks 4→5→6, interleaved.
    const together = interleave(DAY, [
      [1, 1], [2, 4], [1, 2], [2, 5], [1, 3], [2, 6],
    ]);
    expect(ranking([...solo, ...together])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("lets one person's order beat a newer cross-person pair", () => {
    // Store order 1 < 2. Alone: 1, 2, 3. Together, A is still at the shelf
    // for 1 while B already ticks off 2 further on.
    const alone = trip(0, [1, 2, 3]);
    const together = interleave(DAY, [[2, 2], [1, 1], [1, 3]]);
    const order = ranking([...alone, ...together]);
    expect(order.indexOf(1)).toBeLessThan(order.indexOf(2));
  });

  it("uses a cross-person pair when nothing else speaks to it", () => {
    const together = interleave(0, [[2, 2], [1, 1], [1, 3], [2, 4]]);
    const order = ranking(together);
    expect(order.indexOf(2)).toBeLessThan(order.indexOf(1));
  });

  it("lets an old one-person observation yield to a much newer cross-person one", () => {
    const rows = [...trip(0, [1, 2, 3])];
    // Many trips without 1 and 2 age the alone-observation away …
    for (let d = 1; d <= 8; d++) rows.push(...trip(d * DAY, [3, 4, 5]));
    // … then a joint trip has 2 before 1.
    rows.push(...interleave(9 * DAY, [[2, 2], [1, 1], [1, 3]]));
    const order = ranking(rows);
    expect(order.indexOf(2)).toBeLessThan(order.indexOf(1));
  });

  it("treats rows without a user as one person (history before user tracking)", () => {
    const rows = trip(0, [1, 2, 3]).map((r) => ({ ...r, userId: null }));
    expect(ranking(rows)).toEqual([1, 2, 3]);
  });

  it("pools a category over its articles to place unseen articles", () => {
    // Category 100 = {1, 2} at the front, category 200 = {3, 4} at the back.
    const cat = (id: number) => (id <= 2 ? 100 : 200);
    const rows = [...trip(0, [1, 2, 3, 4], cat), ...trip(DAY, [2, 1, 4, 3], cat)];
    const { category } = scores(rows);
    expect(category.get(100)!).toBeLessThan(category.get(200)!);
  });
});

describe("walk corrections", () => {
  /** A correction saved at `at`: the list as left, and which were moved. */
  function correction(
    at: number,
    ingredientIds: number[],
    moved: number[],
    categoryOf: (id: number) => number | null = () => null,
  ): WalkCorrection {
    return {
      createdAt: at,
      items: ingredientIds.map((ingredientId) => ({
        ingredientId,
        categoryId: categoryOf(ingredientId),
        moved: moved.includes(ingredientId),
      })),
    };
  }

  /** Full order (computeWalkOrder keeps articles below the evidence bar). */
  function walk(rows: PurchaseRow[], corrections: WalkCorrection[] = []) {
    return computeWalkOrder(rows, corrections).map((d) => d.ingredientId);
  }

  it("places a moved article against the whole list, over a long history", () => {
    const rows: PurchaseRow[] = [];
    // Five trips agree: 4 (overlooked every time) comes last.
    for (let d = 0; d < 5; d++) rows.push(...trip(d * DAY, [1, 2, 3, 4]));
    expect(ranking(rows)).toEqual([1, 2, 3, 4]);
    const fixed = correction(6 * DAY, [1, 4, 2, 3], [4]);
    expect(walk(rows, [fixed])).toEqual([1, 4, 2, 3]);
    // The scored order the shopping list uses agrees.
    const scored = computeLearnedOrder(rows, [fixed])
      .ingredients.sort((a, b) => a.score - b.score)
      .map((e) => e.ingredientId);
    expect(scored).toEqual([1, 4, 2, 3]);
  });

  it("does not cement the order of articles it didn't move", () => {
    // 1 and 2 were never seen together; the list showed 1 before 2 and the
    // user only moved 3. One later trip with 2 before 1 decides.
    const fixed = correction(0, [1, 2, 3], [3]);
    const later = trip(DAY, [2, 1]);
    expect(walk(later, [fixed])).toEqual([2, 1, 3]);
  });

  it("ignores a correction in which nothing was moved", () => {
    const rows = trip(0, [1, 2, 3]);
    expect(walk(rows, [correction(DAY, [3, 1, 2], [])])).toEqual([1, 2, 3]);
  });

  it("places articles only the correction knows", () => {
    const rows = trip(0, [1, 2, 3]);
    expect(walk(rows, [correction(DAY, [1, 9, 2, 3], [9])])).toEqual([1, 9, 2, 3]);
  });

  it("holds against one disagreeing trip after it", () => {
    const fixed = correction(0, [1, 4, 2, 3], [4]);
    expect(walk(trip(DAY, [1, 2, 3, 4]), [fixed])).toEqual([1, 4, 2, 3]);
  });

  it("keeps learning: a few consistent later trips move the article again", () => {
    const fixed = correction(0, [1, 4, 2, 3], [4]);
    const rows: PurchaseRow[] = [];
    for (let d = 1; d <= 3; d++) rows.push(...trip(d * DAY, [1, 2, 3, 4]));
    expect(walk(rows, [fixed])).toEqual([1, 2, 3, 4]);
  });

  it("lets the newest correction of an article win", () => {
    const history = trip(-DAY, [1, 2]);
    const older = correction(0, [3, 1, 2], [3]);
    const newer = correction(DAY, [1, 2, 3], [3]);
    expect(walk(history, [older, newer])).toEqual([1, 2, 3]);
    expect(walk(history, [newer, older].map((c, i) => ({ ...c, createdAt: i })))).toEqual([3, 1, 2]);
  });

  it("feeds the category order with the moved article's pairs", () => {
    const cat = (id: number) => (id <= 2 ? 100 : 200);
    const rows = [...trip(0, [1, 2, 3], cat), ...trip(DAY, [2, 1, 3], cat)];
    const { categories } = computeLearnedOrder(rows, [
      correction(2 * DAY, [3, 4, 1, 2], [3, 4], cat),
    ]);
    const score = new Map(categories.map((c) => [c.categoryId, c.score]));
    expect(score.get(200)!).toBeLessThan(score.get(100)!);
  });
});

describe("category hints", () => {
  const GEMUESE = 100;
  const PILZE = 200;
  // 1 Paprika, 2 Champignons, 3 Karotten — ids chosen so that without a hint
  // the tie between 2 and 3 would fall to the lower id (Champignons).
  const cat = (id: number) => (id === 2 ? PILZE : GEMUESE);

  it("orders articles never seen together by their categories", () => {
    // Paprika → Champignons, Paprika → Karotten; never Karotten with
    // Champignons. Gemüse comes before Pilze, so Karotten go first.
    const rows = [
      ...trip(0, [1, 2], cat),
      ...trip(DAY, [1, 3], cat),
      ...trip(2 * DAY, [1, 2], cat),
      ...trip(3 * DAY, [1, 3], cat),
    ];
    expect(computeWalkOrder(rows).map((d) => d.ingredientId)).toEqual([1, 3, 2]);
    expect(ranking(rows)).toEqual([1, 3, 2]);
  });

  it("never overrules a real observation", () => {
    // One trip had Champignons before Karotten: that decides.
    const rows = [
      ...trip(0, [1, 2], cat),
      ...trip(DAY, [1, 3], cat),
      ...trip(2 * DAY, [2, 3], cat),
    ];
    expect(computeWalkOrder(rows).map((d) => d.ingredientId)).toEqual([1, 2, 3]);
  });

  it("falls back to the store's configured category order", () => {
    // 10 (Obst) and 20 (Käse) never together, nor their categories; the
    // store has Käse (2) before Obst (1).
    const catOf = (id: number) => (id === 10 ? 1 : id === 20 ? 2 : 3);
    const rows = [...trip(0, [5, 10], catOf), ...trip(DAY, [5, 20], catOf)];
    const order = (configured: number[]) =>
      computeWalkOrder(rows, [], { configuredCategoryOrder: configured }).map(
        (d) => d.ingredientId,
      );
    expect(order([3, 2, 1])).toEqual([5, 20, 10]);
    expect(order([3, 1, 2])).toEqual([5, 10, 20]);
  });

  it("does not count hints as evidence", () => {
    // 2 and 3 were seen once each: below the score minimum, hint or not.
    const rows = [...trip(0, [1, 2], cat), ...trip(DAY, [1, 3], cat)];
    const scored = computeLearnedOrder(rows).ingredients.map((e) => e.ingredientId);
    expect(scored).toEqual([1]);
  });
});

describe("computeWalkOrder details", () => {
  it("lists articles below the evidence threshold too", () => {
    const rows = trip(0, [1, 2]);
    expect(computeLearnedOrder(rows).ingredients).toEqual([]);
    expect(computeWalkOrder(rows).map((d) => d.ingredientId)).toEqual([1, 2]);
  });

  it("reports strength, evidence and how each neighbour pair is backed", () => {
    const cat = (id: number) => (id === 4 ? 200 : 100);
    // 1 → 2 → 3 seen twice; 4 (other category) seen only after 1; 5 (no
    // category) seen only after 1: nothing orders it against 2–4.
    const rows = [
      ...trip(0, [1, 2, 3], cat),
      ...trip(DAY, [1, 2, 3], cat),
      ...trip(2 * DAY, [1, 4], cat),
      ...trip(3 * DAY, [1, 5], () => null),
    ];
    const details = computeWalkOrder(rows);
    const byId = new Map(details.map((d) => [d.ingredientId, d]));
    expect(details[0]).toMatchObject({ ingredientId: 1, relation: null, tie: false });
    expect(details[0].strength).toBe(0);
    expect(details.at(-1)!.strength).toBe(1);
    expect(byId.get(1)!.evidence).toBe(6);
    expect(byId.get(2)).toMatchObject({ relation: "observed", evidence: 4 });
    // 4 sits behind 3 by category (Gemüse before 200), not by observation.
    const four = details.findIndex((d) => d.ingredientId === 4);
    expect(details[four - 1].ingredientId).toBe(3);
    expect(details[four].relation).toBe("category");
    // 5 has no category: wherever it lands, its neighbour relation is a
    // guess unless that neighbour is 1.
    const five = details.findIndex((d) => d.ingredientId === 5);
    if (details[five - 1].ingredientId !== 1) {
      expect(details[five].relation).toBe("inferred");
    }
  });

  it("flags a tie between two articles the model can't tell apart", () => {
    // 2 and 3 both only follow 1, same category, never together.
    const rows = [...trip(0, [1, 2]), ...trip(DAY, [1, 3])];
    const details = computeWalkOrder(rows);
    expect(details[1].tie).toBe(false);
    expect(details[2]).toMatchObject({ relation: "inferred", tie: true });
  });
});
