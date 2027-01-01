import { describe, expect, it } from "vite-plus/test";
import { sideAt } from "./drop.ts";

describe("dropping a page on a row", () => {
  it.each([
    [0, "before"],
    [0.24, "before"],
    [0.25, "inside"],
    [0.75, "inside"],
    [0.76, "after"],
  ])("puts it at %d of the row %s", (at, side) => {
    expect(sideAt(at, false)).toBe(side);
  });

  it("puts it in front of the pages inside, below a row that is open", () => {
    expect(sideAt(0.9, true)).toBe("first");
    expect(sideAt(0.5, true)).toBe("inside");
    expect(sideAt(0.1, true)).toBe("before");
  });
});
