import { describe, expect, it } from "vitest";

import { storesWithItems } from "@/lib/shopping/stores-with-items";

const stores = [
  { id: 1, name: "Rewe" },
  { id: 2, name: "Aldi" },
  { id: 3, name: "Edeka" },
  { id: 4, name: "Lidl" },
];

describe("storesWithItems", () => {
  it("lists only stores with items, most items first, ties by name", () => {
    const counts = new Map([
      [1, 2],
      [2, 5],
      [3, 2],
      [4, 0],
    ]);
    expect(storesWithItems(stores, counts).map((s) => [s.name, s.count])).toEqual([
      ["Aldi", 5],
      ["Edeka", 2],
      ["Rewe", 2],
    ]);
  });

  it("keeps the selected store even when nothing is left there", () => {
    const counts = new Map([[2, 1]]);
    expect(storesWithItems(stores, counts, 4).map((s) => [s.name, s.count])).toEqual([
      ["Aldi", 1],
      ["Lidl", 0],
    ]);
  });

  it("is empty when nothing is left anywhere", () => {
    expect(storesWithItems(stores, new Map())).toEqual([]);
  });
});

describe("storesWithItems ranked by past availability", () => {
  it("puts stores with more already-bought open articles first, whatever their total", () => {
    // Lidl is rarely visited: everything counts as available there, nothing proven.
    const counts = new Map([
      [1, 6],
      [2, 4],
      [4, 12],
    ]);
    const proven = new Map([
      [1, 5],
      [2, 4],
      [4, 0],
    ]);
    expect(storesWithItems(stores, counts, null, proven).map((s) => s.name)).toEqual([
      "Rewe",
      "Aldi",
      "Lidl",
    ]);
  });

  it("falls back to the total when nothing is proven yet", () => {
    const counts = new Map([
      [1, 2],
      [4, 3],
    ]);
    expect(storesWithItems(stores, counts, null, new Map()).map((s) => s.name)).toEqual([
      "Lidl",
      "Rewe",
    ]);
  });
});
