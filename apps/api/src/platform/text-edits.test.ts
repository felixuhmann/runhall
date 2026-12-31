import { describe, expect, it } from "vite-plus/test";
import { applyEdits, explainRefusal } from "./text-edits.ts";

const page = "# Pay\n\nSalaries go out on the 25th.\nBonuses go out in March.\n";

describe("editing a text by its passages", () => {
  it("replaces each passage where it stands, in any order", () => {
    expect(
      applyEdits(page, [
        { old: "in March", new: "in April" },
        { old: "the 25th", new: "the 28th" },
      ]),
    ).toEqual({ text: "# Pay\n\nSalaries go out on the 28th.\nBonuses go out in April.\n" });
  });

  it("looks for every passage in the text before the edits", () => {
    expect(
      applyEdits("one two", [
        { old: "one", new: "two" },
        { old: "two", new: "three" },
      ]),
    ).toEqual({ text: "two three" });
    expect(
      applyEdits("one", [
        { old: "one", new: "two" },
        { old: "two", new: "three" },
      ]),
    ).toEqual({ refusal: { reason: "missing", edit: 2 } });
  });

  it("makes none when one of them cannot be made", () => {
    expect(
      applyEdits(page, [
        { old: "the 25th", new: "the 28th" },
        { old: "in May", new: "in June" },
      ]),
    ).toEqual({ refusal: { reason: "missing", edit: 2 } });
    expect(applyEdits(page, [{ old: "go out", new: "leave" }])).toEqual({
      refusal: { reason: "repeated", edit: 1, times: 2 },
    });
    expect(
      applyEdits(page, [
        { old: "on the 25th", new: "late" },
        { old: "Salaries go out on", new: "We pay on" },
      ]),
    ).toEqual({ refusal: { reason: "overlapping", edit: 2, other: 1 } });
    expect(applyEdits(page, [{ old: "", new: "" }])).toEqual({
      refusal: { reason: "empty", edit: 1 },
    });
  });

  it("counts matches that overlap", () => {
    expect(applyEdits("1000 euros", [{ old: "00", new: "50" }])).toEqual({
      refusal: { reason: "repeated", edit: 1, times: 2 },
    });
  });

  it("never takes a passage that only looks like the one that is gone", () => {
    const edit = { old: "10-20", new: "21-30" };
    expect(applyEdits("Sales: 10–20\nFinance: 10-20", [edit])).toEqual({
      text: "Sales: 10–20\nFinance: 21-30",
    });
    const refusal = { reason: "missing", edit: 1 };
    expect(applyEdits("Sales: 10–20\nFinance: 13-27", [edit])).toEqual({ refusal });
    for (const [text, old] of [
      ["Jay’s", "Jay's"],
      ["“trial”", '"trial"'],
      ["3\u00A0months", "3 months"],
    ] as const) {
      expect(applyEdits(text, [{ old, new: "None" }])).toEqual({ refusal });
    }
  });

  it("takes a new text word for word", () => {
    expect(applyEdits("Costs: x", [{ old: "x", new: "$& and $1" }])).toEqual({
      text: "Costs: $& and $1",
    });
  });

  it("adds a line for an empty old text, also to an empty text", () => {
    expect(applyEdits("", [{ old: "", new: "First" }])).toEqual({ text: "First" });
    expect(
      applyEdits("First", [
        { old: "", new: "Second" },
        { old: "", new: "Third" },
      ]),
    ).toEqual({ text: "First\nSecond\nThird" });
    expect(applyEdits(page, [{ old: "", new: "Ask Ana." }])).toEqual({ text: `${page}Ask Ana.` });
  });

  it("removes a passage, and a whole line with its line break", () => {
    const note = "Short answers\nWorks in Finance\nIn German";
    const without = (...lines: Array<string>) =>
      applyEdits(
        note,
        lines.map((old) => ({ old, new: "" })),
      );
    expect(without(" in Finance")).toEqual({ text: "Short answers\nWorks\nIn German" });
    expect(without("Short answers")).toEqual({ text: "Works in Finance\nIn German" });
    expect(without("Works in Finance")).toEqual({ text: "Short answers\nIn German" });
    expect(without("In German")).toEqual({ text: "Short answers\nWorks in Finance" });
    expect(without("Works in Finance", "In German")).toEqual({ text: "Short answers\n" });
    expect(without("Short answers", "Works in Finance", "In German")).toEqual({ text: "" });
  });
});

it("tells the model which edit was refused and why", () => {
  const told = [
    explainRefusal({ reason: "missing", edit: 2 }, "note"),
    explainRefusal({ reason: "repeated", edit: 1, times: 3 }, "page"),
    explainRefusal({ reason: "overlapping", edit: 1, other: 2 }, "page"),
    explainRefusal({ reason: "empty", edit: 1 }, "page"),
  ];
  expect(told).toEqual([
    "The old text of edit 2 is not in the note, which may have changed since you read it. An old text has to be exact, with its quotes, dashes and spaces.",
    "The old text of edit 1 occurs 3 times in the page. Take a longer passage that occurs once.",
    "Edits 1 and 2 change the same passage. Make them one edit.",
    "Edit 1 has neither an old nor a new text.",
  ]);
});
