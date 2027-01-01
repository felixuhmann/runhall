import type { Lookup } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { labelOfLookup } from "./lookup-text.ts";

const id = "11111111-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const search = { kind: "search" as const, query: "tax", found: 2, inSales: 0, inRoutines: 0 };
const skill = { kind: "skill" as const, name: "invoices", file: null, isDone: true };
const own = { id, name: "Invoices", version: 3 };
const connected = { id, name: "Invoices", server: "Books" };

it.each<[Lookup, string]>([
  [search, "Searched for “tax” · 2 pages"],
  [{ ...search, found: null }, "Searched for “tax”"],
  [{ ...search, found: 0 }, "Searched for “tax” · no pages"],
  [
    { ...search, found: 0, inSales: 2, inRoutines: 1 },
    "Searched for “tax” · 2 in Sales · 1 routine",
  ],
  [{ kind: "read", page: { id, title: "Plan" }, isDone: true }, "Read Plan"],
  [{ kind: "read", page: null, isDone: false }, "Opening a page"],
  [{ kind: "read", page: null, isDone: true }, "Tried a page that is not there"],
  [{ kind: "step", position: 3 }, "Read an earlier step again"],
  [
    { kind: "threads", query: null, found: 20, hasMore: true },
    "Looked through threads · 20 or more threads",
  ],
  [{ kind: "thread", thread: { id, title: "Prices", agentId: id }, isDone: true }, "Read “Prices”"],
  [{ kind: "routines", found: 1 }, "Looked through its routines · 1 routine"],
  [{ kind: "routine", routine: null, isDone: true }, "Tried a routine that is not there"],
  [
    { kind: "issues", query: "late", filter: ["Urgent", "No assignee"], found: 1 },
    "Searched issues for “late” · Urgent, No assignee · 1 issue",
  ],
  [
    { kind: "issue", issue: { number: 12, key: "FOR-12", title: "Late" }, isDone: true },
    "Read FOR-12 Late",
  ],
  [
    { kind: "projects", of: "objective", query: null, filter: [], found: 2 },
    "Looked through objectives · 2 objectives",
  ],
  [{ kind: "project", of: "objective", project: null, isDone: false }, "Opening an objective"],
  [
    { kind: "customers", of: "company", query: null, filter: [], found: 3 },
    "Looked through companies · 3 companies",
  ],
  [
    { kind: "customer", of: "deal", customer: null, isDone: true },
    "Tried a deal that is not there",
  ],
  [
    { kind: "report", filter: ["This quarter"], isDone: true },
    "Read the sales report · This quarter",
  ],
  [{ ...skill, skill: null, isDone: false }, "Loading invoices"],
  [{ ...skill, file: "tax.md", skill: null }, "Tried tax.md that is not there"],
  [{ ...skill, skill: own }, "Used Invoices, version 3"],
  [{ ...skill, file: "tax.md", skill: own }, "Read tax.md of Invoices, version 3"],
  [{ ...skill, skill: connected }, "Read Invoices from Books"],
  [{ ...skill, file: "tax.md", skill: connected }, "Read tax.md of Invoices from Books"],
  [{ kind: "skills", query: "tax", found: 0 }, "Looked for skills about “tax” · no skills"],
])("says what %o was", (lookup, label) => {
  expect(labelOfLookup(lookup)).toBe(label);
});
