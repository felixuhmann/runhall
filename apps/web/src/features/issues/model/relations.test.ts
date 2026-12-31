import { progressOf } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { tiesIn, withinIssue } from "./relations.ts";

const issue = (number: number, more: Partial<IssueSummary> = {}): IssueSummary => ({
  id: String(number),
  number,
  title: `Issue ${number}`,
  status: "todo",
  priority: "none",
  assignee: null,
  agentId: null,
  dueOn: null,
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  position: null,
  parent: null,
  pointsTo: [],
  ...more,
});
const blocks = (number: number) => ({ pointsTo: [{ kind: "blocks" as const, number }] });

it("counts what is done of the sub-issues that still matter, one level deep", () => {
  const all = [
    issue(1),
    issue(2, { parent: 1, status: "done" }),
    issue(3, { parent: 1, status: "done" }),
    issue(4, { parent: 1, status: "backlog" }),
    issue(5, { parent: 1, status: "canceled" }),
    issue(6, { parent: 1, status: "duplicate" }),
    issue(7, { parent: 4 }),
  ];
  const ties = tiesIn(all);
  expect(progressOf(ties(all[0]!).children)).toEqual({ done: 2, of: 3 });
  expect(progressOf(ties(all[3]!).children)).toEqual({ done: 0, of: 1 });
  expect(ties(all[1]!).children).toEqual([]);
});

it("holds up an open issue until everything that blocks it is closed or in Trash", () => {
  const blocked = issue(1);
  const blockersOf = (...others: Array<IssueSummary>) =>
    tiesIn([blocked, ...others])(blocked).blockers.map(({ number }) => number);
  const one = issue(2, { ...blocks(1), status: "backlog" });
  const two = issue(3, blocks(1));
  expect(blockersOf(one, two)).toEqual([2, 3]);
  expect(blockersOf(one, { ...two, status: "canceled" })).toEqual([2]);
  expect(blockersOf({ ...one, status: "done" })).toEqual([]);
  expect(blockersOf()).toEqual([]);
  expect(blockersOf(issue(4, { pointsTo: [{ kind: "related", number: 1 }] }))).toEqual([]);

  const closed = { ...blocked, status: "done" as const };
  expect(tiesIn([closed, one])(closed).blockers).toEqual([]);
});

it("finds everything below an issue", () => {
  const all = [issue(1), issue(2, { parent: 1 }), issue(3, { parent: 2 }), issue(4)];
  expect([...withinIssue(all, 1)]).toEqual([1, 2, 3]);
  expect([...withinIssue(all, 4)]).toEqual([4]);
});
