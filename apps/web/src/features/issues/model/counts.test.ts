import { issueViewSettings } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { readAddress } from "./address.ts";
import { countsIn } from "./counts.ts";
import { answer, issue, looker, mira } from "./issues.fixtures.ts";

it("counts the issues of each view as its list shows them", () => {
  const issues = [
    issue(1, { assignee: mira }),
    issue(2, { status: "in_progress", priority: "high" }),
    issue(3, { status: "backlog", assignee: mira }),
    issue(4, { status: "done", priority: "high", assignee: mira }),
  ];
  const settings = issueViewSettings.parse({ ...readAddress("?view=all"), priority: ["high"] });
  const views = [{ kind: "issue" as const, id: "urgent", name: "Urgent", revision: 1, settings }];
  expect(Object.fromEntries(countsIn(answer({ issues, views }), looker))).toEqual({
    mine: 2,
    active: 2,
    backlog: 1,
    all: 4,
    urgent: 2,
  });
});

it("knows no number before the list is there", () => {
  expect(countsIn(undefined, looker).get("active")).toBeUndefined();
});
