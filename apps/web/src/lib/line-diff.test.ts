import { expect, it } from "vite-plus/test";
import { lineDiff, nearChanges } from "./line-diff.ts";

const shown = (before: string, after: string) =>
  lineDiff(before, after).map(
    ({ kind, text }) => ({ same: " ", removed: "-", added: "+" })[kind] + text,
  );

it("keeps what is the same and names what was removed and added", () => {
  expect(shown("a\nb\nc\nd", "a\nx\nc\nd\ne")).toEqual([" a", "-b", "+x", " c", " d", "+e"]);
  expect(shown("", "a")).toEqual(["+a"]);
  expect(shown("a\n", "a\nb\n")).toEqual([" a", "+b"]);
  expect(shown("a", "")).toEqual(["-a"]);
  expect(shown("a\na", "a")).toEqual([" a", "-a"]);
  expect(shown("one\ntwo\nthree", "three\none\ntwo")).toEqual(["+three", " one", " two", "-three"]);
});

const long = (word: string) => Array.from({ length: 3000 }, (_, i) => word + i).join("\n");

it("replaces a very long middle as a whole", () => {
  const lines = lineDiff("start\n" + long("a"), "start\n" + long("b"));
  expect(lines).toHaveLength(6001);
  expect(lines[0]).toEqual({ kind: "same", text: "start" });
});

it("leaves out what is far from a change and says how much", () => {
  const before = Array.from({ length: 20 }, (_, i) => String(i)).join("\n");
  const parts = nearChanges(lineDiff(before, before.replace("\n10\n", "\nten\n")));
  expect(parts.map((part) => (typeof part === "number" ? `(${part})` : part.text))).toEqual([
    "(7)",
    "7",
    "8",
    "9",
    "10",
    "ten",
    "11",
    "12",
    "13",
    "(6)",
  ]);
  expect(nearChanges(lineDiff("a\nb", "a\nb"))).toEqual([2]);
});
