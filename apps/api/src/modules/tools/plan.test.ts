import { expect, it } from "vite-plus/test";
import { idsIn } from "./plan.ts";

const [one, other] = [
  "0190a8f0-0000-7000-8000-000000000001",
  "0190a8f0-0000-7000-8000-000000000002",
];

it("finds every ID of a change in its order, before and after, and nothing else", () => {
  expect(
    idsIn([
      { property: "company", from: other, to: one },
      { kind: "customer", detail: { from: { id: one, name: "Northstar" }, to: null } },
      { property: "description", from: `See ${one}.`, to: "" },
      { property: "once", from: 5, to: undefined },
    ]),
  ).toEqual([other, one, one]);
  expect(idsIn(undefined)).toEqual([]);
});
