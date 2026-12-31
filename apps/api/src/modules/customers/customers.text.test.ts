import type { CustomerKind } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { changeBy, lookupOf } from "../tools/results.text.ts";

const customer = { id: "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a", name: "Northstar" };
const by = (tool: string, output: unknown) => changeBy({ tool, output });

describe.each(["company", "contact"] as const)("a call about a %s", (kind: CustomerKind) => {
  it("says what it looks for before it knows what it finds", () => {
    const find = (output?: unknown) =>
      lookupOf(
        { toolName: "find_customers", input: { kind, words: " north ", owner: ["me", "Jay"] } },
        output,
      );
    const asked = { kind: "customers", of: kind, query: "north", filter: ["Me", "Jay"] };
    expect(find()).toEqual({ ...asked, found: null });
    expect(find({ total: 0, customers: [], ownFields: [] })).toEqual({ ...asked, found: 0 });
    const open = (output?: unknown) =>
      lookupOf({ toolName: "read_customer", input: { kind, id: customer.id } }, output);
    const opened = { kind: "customer", of: kind };
    expect(open()).toEqual({ ...opened, customer: null, isDone: false });
    expect(open({ ...customer, kind })).toEqual({ ...opened, customer, isDone: true });
    expect(open("There is none.")).toEqual({ ...opened, customer: null, isDone: true });
  });

  it("says what was saved, or why nothing was", () => {
    const saved = { text: "Saved.", customer: { ...customer, kind } };
    expect(by("create_customer", saved)).toEqual({ kind: "customer", did: "created", ...saved });
    expect(by("change_customer", saved)).toEqual({ kind: "customer", did: "changed", ...saved });
    expect(by("log_activity", saved)).toEqual({ kind: "customer", did: "logged", ...saved });
    expect(by("change_customer", "Enter a name.")).toEqual({
      kind: "customer",
      did: "changed",
      text: "Enter a name.",
      customer: null,
    });
  });
});

it("says every filter as people read it", () => {
  const input = {
    kind: "company",
    relationship: ["former_customer"],
    owner: ["none"],
    label: ["none", " Support "],
  };
  expect(lookupOf({ toolName: "find_customers", input })).toMatchObject({
    query: null,
    filter: ["Former customer", "No owner", "No label", "Support"],
  });
});

it("says what went to Trash or came back, and what became of a label", () => {
  const issue = { kind: "issue", number: 4, key: "FOR-4", title: "Invoice" };
  const moved = { text: "Moved it.", item: issue };
  expect(by("move_to_trash", moved)).toEqual({ kind: "trash", did: "trashed", ...moved });
  expect(by("restore", "It is not there.")).toEqual({
    kind: "trash",
    did: "restored",
    text: "It is not there.",
    item: null,
  });
  expect(by("create_label", { text: "Created it.", label: { id: customer.id } })).toEqual({
    kind: "label",
    text: "Created it.",
    isDone: true,
  });
  expect(by("create_label", "It is there.")).toEqual({
    kind: "label",
    text: "It is there.",
    isDone: false,
  });
});
