import type { RecordedAction } from "@company/computer";
import { expect, it } from "vite-plus/test";
import { isShown, linesOf } from "./recordings.rules.ts";

const url = "https://shop.example/order";
const field = { role: "input", name: "Name" };

it("says what someone did by what the elements say", () => {
  const actions: Array<RecordedAction> = [
    { kind: "navigate", url },
    { kind: "navigate", url },
    { kind: "type", url, target: field, value: "Jay\0" },
    { kind: "type", url, target: field, value: "" },
    { kind: "type", url, target: field, value: null },
    { kind: "choose", url, target: { role: "select", name: "Month" }, value: "May" },
    { kind: "choose", url, target: { role: "select", name: "Month" }, value: null },
    { kind: "check", url, target: { role: "input", name: "Express" }, checked: true },
    { kind: "check", url, target: { role: "input", name: "Express" }, checked: false },
    { kind: "upload", url, target: { role: "input", name: "" }, value: "a.csv" },
    { kind: "press", url, target: field, key: "Enter" },
    { kind: "click", url, target: { role: "a", name: "Help" } },
    { kind: "click", url, target: { role: "div", name: "" } },
    { kind: "navigate", url: "chrome-error:" },
  ];
  expect(linesOf(actions).map(({ text }) => text)).toEqual([
    "Open " + url,
    "Type “Jay” into the field “Name”",
    "Empty the field “Name”",
    "Type something hidden into the field “Name”",
    "Choose “May” in the list “Month”",
    "Choose something hidden in the list “Month”",
    "Tick the field “Express”",
    "Untick the field “Express”",
    "Upload “a.csv” with a field without a name",
    "Press Enter on the field “Name”",
    "Click the link “Help”",
    "Click an element without a name",
    "Open a page without an address",
  ]);
});

it("cuts a long entry, says so and still names the field", () => {
  const target = { role: "input", name: "Shipping directions" };
  const [line] = linesOf([{ kind: "type", url, target, value: "x".repeat(1200) }]);
  expect(line?.text).toBe(
    `Type “${"x".repeat(500)}…” (shortened) into the field “Shipping directions”`,
  );
});

it("counts pages that open by themselves as nothing shown", () => {
  expect(isShown([{ kind: "navigate", url }])).toBe(false);
  expect(isShown([{ kind: "press", url, target: field, key: "Escape" }])).toBe(true);
});
