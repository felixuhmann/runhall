import { expect, it } from "vite-plus/test";
import { assignTo, changeKeys, changes } from "./changes.ts";
import type { Changed } from "./changes.ts";
import { issue, mira } from "./issues.fixtures.ts";

it("gives someone only the issues that they do not have", () => {
  const [none, own, other] = [
    issue(1),
    issue(2, { assignee: mira }),
    issue(3, { assignee: { userId: "ana", name: "Ana" } }),
  ];
  expect(assignTo([none, own, other], "mira")).toEqual([
    { issue: none, input: { property: "assignee", from: null, to: "mira" } },
    { issue: other, input: { property: "assignee", from: "ana", to: "mira" } },
  ]);
});

it("has a key of its own for each change, a capital one with Shift", () => {
  const asked: Array<Changed> = [];
  const keys = changeKeys((what) => asked.push(what));
  for (const { shortcut } of changes) {
    const key = shortcut.startsWith("Shift+") ? shortcut.slice(-1) : shortcut.toLowerCase();
    keys[key]?.();
  }
  expect(asked).toEqual(changes.map(({ what }) => what));
});
