import { describe, expect, it } from "vitest";
import { moveBehind } from "@/components/settings/stammdaten/edit-forms/walk-order-editor";

describe("moveBehind", () => {
  const list = ["a", "b", "c", "d", "e"];
  it("moves an item up behind an earlier one", () => {
    expect(moveBehind(list, 4, 0)).toEqual(["a", "e", "b", "c", "d"]);
  });
  it("moves an item down behind a later one", () => {
    expect(moveBehind(list, 0, 2)).toEqual(["b", "c", "a", "d", "e"]);
  });
  it("moves to the front with -1", () => {
    expect(moveBehind(list, 3, -1)).toEqual(["d", "a", "b", "c", "e"]);
  });
  it("is a no-op behind itself or its predecessor", () => {
    expect(moveBehind(list, 2, 2)).toEqual(list);
    expect(moveBehind(list, 2, 1)).toEqual(list);
  });
});
