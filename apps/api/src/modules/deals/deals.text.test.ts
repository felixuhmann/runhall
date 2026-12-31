import { expect, it } from "vite-plus/test";
import { changeBy, lookupOf } from "../tools/results.text.ts";

const deal = { id: "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a", name: "Customer portal" };
const sum = { once: 0, monthly: 0, currency: "EUR" };

it("says which deals it looks for before it knows what it finds", () => {
  const input = {
    words: " portal ",
    owner: ["me", "none"],
    stage: ["Lead"],
    source: ["existing_customer", "none"],
    closes: ["month", "none"],
  };
  const asked = {
    kind: "customers",
    of: "deal",
    query: "portal",
    filter: ["Me", "No owner", "Lead", "Existing customer", "No source", "Closes: This month"],
  };
  const find = (output?: unknown) => lookupOf({ toolName: "find_deals", input }, output);
  expect(find()).toEqual({ ...asked, filter: [...asked.filter, "No closing day"], found: null });
  expect(find({ total: 0, sum, stages: [], deals: [], ownFields: [] })).toMatchObject({ found: 0 });
});

it("says which deal it opened, and that it found none", () => {
  const open = (output?: unknown) =>
    lookupOf({ toolName: "read_deal", input: { id: deal.id } }, output);
  const opened = { kind: "customer", of: "deal" };
  expect(open()).toEqual({ ...opened, customer: null, isDone: false });
  expect(open(deal)).toEqual({ ...opened, customer: deal, isDone: true });
  expect(open("There is none.")).toEqual({ ...opened, customer: null, isDone: true });
});

const by = (tool: string, output: unknown) => changeBy({ tool, output });
it("says what was saved, or why nothing was", () => {
  const saved = { text: "Saved.", customer: { ...deal, kind: "deal" } };
  expect(by("create_deal", saved)).toEqual({ kind: "customer", did: "created", ...saved });
  expect(by("change_deal", "Enter a name.")).toEqual({
    kind: "customer",
    did: "changed",
    text: "Enter a name.",
    customer: null,
  });
  expect(by("change_sales_settings", { text: "Done." })).toEqual({
    kind: "salesSettings",
    text: "Done.",
    isDone: true,
  });
  expect(by("change_sales_settings", "Nothing was changed.")).toMatchObject({ isDone: false });
});
