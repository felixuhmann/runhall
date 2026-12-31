import { describe, expect, it } from "vite-plus/test";
import { addressOf, pastedTarget, pathOf, targetOf } from "./live-links.ts";
import type { LiveTarget } from "./live-links.ts";

const ID = "0b7c8f3e-3f0b-4a0e-9b1c-2f0d8a1b2c3d";
const here = { origin: "https://run.example", pathname: "/w/forma/issues/3" };

const targets: Array<[string, LiveTarget, string]> = [
  [`page:${ID}`, { kind: "page", id: ID }, `brain/${ID}`],
  ["issue:12", { kind: "issue", number: 12 }, "issues/12"],
  [`company:${ID}`, { kind: "company", id: ID }, `sales/companies/${ID}`],
  [`contact:${ID}`, { kind: "contact", id: ID }, `sales/contacts/${ID}`],
  [`deal:${ID}`, { kind: "deal", id: ID }, `sales/deals/${ID}`],
  [`routine:${ID}`, { kind: "routine", id: ID }, `agents/routines/${ID}`],
];

describe("a link that shows the name of now", () => {
  it.each(targets)(
    "%s leads to its page, and pasting that address makes it",
    (address, target, path) => {
      expect(targetOf(address)).toEqual(target);
      expect(addressOf(target)).toBe(address);
      expect(pathOf("forma", target)).toMatch(new RegExp(`^/w/forma/${path}(?:\\?|$)`, "u"));
      const url = here.origin + pathOf("forma", target);
      expect(pastedTarget(` ${url}\n`, here)).toEqual(target);
      expect(pastedTarget(`${url} and more`, here)).toBeUndefined();
      expect(pastedTarget(url.replace("/forma/", "/other/"), here)).toBeUndefined();
    },
  );

  it("is nothing else", () => {
    for (const other of [
      "deal:12",
      `deal:${ID}/x`,
      `deals:${ID}`,
      `person:${ID}`,
      `see deal:${ID}`,
      "company:",
      "https://a.example",
    ]) {
      expect(targetOf(other)).toBeUndefined();
    }
    for (const path of [
      "sales/deals",
      "sales/deals/new",
      `sales/fields/${ID}`,
      `sales/${ID}`,
      "agents/routines/trash",
      `agents/${ID}`,
    ]) {
      expect(pastedTarget(`${here.origin}/w/forma/${path}`, here)).toBeUndefined();
    }
  });
});
