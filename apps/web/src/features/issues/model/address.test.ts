import { VIEW_FILTER, matchesAll, noFilter } from "@company/shared";
import type { SavedIssueView } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import {
  issuePath,
  issueViews,
  issuesPath,
  linkedIssue,
  pastedIssue,
  readAddress,
  withoutFilters,
} from "./address.ts";
import type { IssueAddress } from "./address.ts";
import { arrangementOf, hasFilter, titleOf } from "./arrangement.ts";
import { issue, looker } from "./issues.fixtures.ts";
import { startIn } from "./start.ts";

const opened = (path: string) => readAddress(new URL(path, "http://runhall.test"));

describe("the address of a list", () => {
  const uuid = "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a";

  it("leaves out what is usual and names the rest", () => {
    expect(issuesPath("w1")).toBe("/w/w1/issues");
    expect(
      issuesPath("w1", { view: "active", group: "status", order: "priority", status: [] }),
    ).toBe("/w/w1/issues");
    const shown: IssueAddress = {
      view: "all",
      status: ["todo", "done"],
      priority: ["high"],
      assignee: ["me", uuid],
      agent: [uuid],
      label: [uuid, "none"],
      project: ["none", uuid],
      deal: ["any", uuid],
      customer: [uuid],
      due: ["overdue"],
      group: "assignee",
      order: "manual",
      layout: "board",
      fromProject: null,
      fromCompany: null,
      fromSales: false,
      saved: null,
      edit: null,
    };
    const path = issuePath("w1", 3, shown);
    expect(path).toBe(
      `/w/w1/issues/3?view=all&status=todo,done&priority=high&assignee=me,${uuid}&agent=${uuid}&label=${uuid},none&project=none,${uuid}&deal=any,${uuid}&customer=${uuid}&due=overdue&group=assignee&order=manual&layout=board`,
    );
    expect(opened(path)).toEqual(shown);
  });

  it("holds the filter of the view beside that of the person", () => {
    const mine = opened("/x?view=mine&priority=high&group=label&order=due&layout=board");
    expect(arrangementOf(mine)).toEqual({
      filters: [VIEW_FILTER.mine, { ...noFilter, priority: ["high"] }],
      group: "label",
      order: "due",
      layout: "board",
    });
    expect(arrangementOf(opened("/x?view=trash")).filters).toEqual([VIEW_FILTER.active, noFilter]);
  });

  it("stays in the project whose issues are open, whatever else is filtered", () => {
    const shown = opened(`/x?fromProject=${uuid}&priority=high`);
    expect(arrangementOf(shown).filters).toEqual([
      { ...noFilter, project: [uuid] },
      { ...noFilter, priority: ["high"] },
    ]);
    expect(issuesPath("w1", shown)).toBe(`/w/w1/projects/${uuid}/issues?priority=high`);
    const path = issuePath("w1", 3, shown);
    expect(path).toBe(`/w/w1/issues/3?priority=high&fromProject=${uuid}`);
    expect(opened(path)).toEqual(shown);
    expect(startIn(shown, looker)).toMatchObject({
      status: "todo",
      assigneeId: null,
      assignment: { projectId: uuid, milestoneId: null },
    });
    expect(hasFilter({ ...shown, ...noFilter })).toBe(false);
    expect(opened("/x?fromProject=app").fromProject).toBeNull();
  });

  it("stays with the company whose issues are open, whatever else is filtered", () => {
    const shown = opened(`/x?fromCompany=${uuid}&priority=high`);
    expect(arrangementOf(shown).filters).toEqual([
      { ...noFilter, customer: [uuid] },
      { ...noFilter, priority: ["high"] },
    ]);
    expect(issuesPath("w1", shown)).toBe(`/w/w1/sales/companies/${uuid}/issues?priority=high`);
    const path = issuePath("w1", 3, shown);
    expect(path).toBe(`/w/w1/issues/3?priority=high&fromCompany=${uuid}`);
    expect(opened(path)).toEqual(shown);
    expect(startIn(shown, looker)).toMatchObject({ assignment: null, companyId: uuid });
    expect(hasFilter({ ...shown, ...noFilter })).toBe(false);
  });

  it("stays with the follow-ups of Sales, all of them or mine", () => {
    const all = opened("/x?fromSales=true&view=all&group=due&deal=none");
    expect(arrangementOf(all).filters).toEqual([
      { ...noFilter, status: ["backlog", ...VIEW_FILTER.active.status], deal: ["any"] },
      { ...noFilter, deal: ["none"] },
    ]);
    expect(titleOf(all, undefined)).toBe("Follow-ups");
    const mine: IssueAddress = { ...all, view: "mine", deal: [uuid] };
    expect(arrangementOf(mine).filters[0]).toMatchObject({ assignee: ["me"], deal: ["any"] });
    expect(titleOf(mine, undefined)).toBe("My follow-ups");
    expect(issuesPath("w1", mine)).toBe(`/w/w1/sales/follow-ups?view=mine&deal=${uuid}&group=due`);
    const path = issuePath("w1", 3, mine);
    expect(path).toBe(`/w/w1/issues/3?view=mine&deal=${uuid}&group=due&fromSales=true`);
    expect(opened(path)).toEqual(mine);
    // Whoever adds one there does it, and the deal is known when they filter by it.
    expect(startIn(mine, looker)).toMatchObject({ assigneeId: "mira", dealId: uuid });
    expect(startIn(all, looker)).toMatchObject({ assigneeId: "mira", dealId: null });
    expect(hasFilter({ ...mine, ...noFilter })).toBe(false);
  });

  it("knows whether someone filters", () => {
    expect(hasFilter(opened("/x?view=mine&group=label&order=due&layout=board"))).toBe(false);
    for (const field of [
      "status=todo",
      "priority=low",
      "assignee=me",
      "agent=none",
      "label=none",
      "project=none",
      "deal=any",
      "due=week",
    ]) {
      expect(hasFilter(opened(`/x?${field}`))).toBe(true);
    }
  });

  it("drops what it does not know and keeps the rest", () => {
    expect(
      opened("/x?view=mine&status=todo,waiting&assignee=me,mira&due=soon&order=loud&layout=board"),
    ).toMatchObject({
      view: "mine",
      status: ["todo"],
      assignee: ["me"],
      due: [],
      order: "priority",
      layout: "board",
    });
  });
});

/** What an address shows while there are these saved views. */
const shownBy = (path: string, views: Array<SavedIssueView>) => {
  const shown = issueViews.resolve(opened(path), views);
  expect(shown).not.toBeNull();
  return shown ?? opened("/x");
};

/** Applies a change to an address, as the browser does. */
const changed = (path: string, next: Partial<IssueAddress>, saved: SavedIssueView) => {
  const written = opened(path);
  const shown = shownBy(path, [saved]);
  return issuesPath("w1", { ...written, ...issueViews.changeOf(shown, next, saved) });
};

describe("a saved view", () => {
  const id = "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a";
  const view = (query: string, revision = 1): SavedIssueView => ({
    id,
    name: "Urgent work",
    ...issueViews.keep(readAddress(query)),
    revision,
  });
  const board = view("?priority=high&group=label&order=newest&layout=board");
  const list = view("?priority=low", 2);
  it("is what it is now behind its short address, on the list and on an issue", () => {
    const short = `/w/w1/issues?saved=${id}`;
    expect(issuesPath("w1", { saved: id })).toBe(short);
    expect(shownBy(short, [board])).toMatchObject({ ...board.settings, saved: id, edit: null });
    expect(shownBy(short, [list])).toMatchObject(list.settings);
    // Whatever else stands there without a revision does not count.
    expect(shownBy(`${short}&priority=urgent`, [list])).toMatchObject(list.settings);
    expect(issueViews.resolve(opened(short), [])).toBeNull();
    const shown = shownBy(short, [board]);
    expect(issuesPath("w1", shown)).toBe(short);
    expect(issuePath("w1", 3, shown)).toBe(`/w/w1/issues/3?saved=${id}`);
    expect(titleOf(shown, board)).toBe("Urgent work");
    expect(titleOf(shown, undefined)).toBe("Saved view");
    expect(titleOf(opened("/x?view=mine"), undefined)).toBe("My issues");
  });

  it("keeps all of my choice from the first change on, whatever others save", () => {
    const short = `/w/w1/issues?saved=${id}`;
    const mine = changed(short, { priority: [] }, board);
    expect(mine).toBe(`/w/w1/issues?group=label&order=newest&layout=board&saved=${id}&edit=1`);
    const more = changed(mine, { layout: "list", group: "status", order: "priority" }, list);
    // Everything is as usual by now, and still it is not the view.
    expect(more).toBe(`${short}&edit=1`);
    const shown = shownBy(more, [list]);
    expect(shown).toMatchObject({ priority: [], layout: "list", edit: 1 });
    expect(shownBy(more, [])).toEqual(shown);
    expect(opened(issuePath("w1", 3, shown))).toEqual(shown);
  });

  it("stands behind its short address again once my changes are saved", () => {
    const shown = shownBy(`/x?saved=${id}&edit=1&priority=low&view=all`, [board]);
    expect(issuesPath("w1", issueViews.afterUpdate(shown, shown, 2))).toBe(
      `/w/w1/issues?saved=${id}`,
    );
    // What I changed meanwhile stays mine and begins from what I saved.
    const more = { ...shown, priority: ["high" as const] };
    expect(issueViews.afterUpdate(more, shown, 2)).toEqual({ ...more, edit: 2 });
  });

  it("lets go of the view it began from like of a filter", () => {
    const shown = shownBy(`/x?saved=${id}`, [board]);
    expect(hasFilter({ ...shown, ...noFilter })).toBe(true);
    const wide = { ...shown, ...withoutFilters(shown) };
    expect(hasFilter(wide)).toBe(false);
    expect(wide).toMatchObject({ view: "all", priority: [], group: "label", layout: "board" });
    expect(withoutFilters(opened("/x?view=mine"))).toEqual(noFilter);
  });

  it("means whoever looks by Me, also beside a person", () => {
    const { settings } = view(`?view=mine&assignee=${id}`);
    const { filters } = arrangementOf(settings);
    const hers = issue(1, { assignee: { userId: id, name: "Ana" } });
    expect(matchesAll(hers, filters, { ...looker, me: id })).toBe(true);
    expect(matchesAll(hers, filters, { ...looker, me: "sam" })).toBe(false);
  });
});

describe("a link to an issue", () => {
  it("holds its number", () => {
    expect(linkedIssue("issue:12")).toBe(12);
    for (const other of ["issue:0", "issue:FOR-12", "issue:12/x", "page:12", "https://a.example"]) {
      expect(linkedIssue(other)).toBeUndefined();
    }
  });

  it("comes from an address in this workspace, and from nothing else", () => {
    const here = { origin: "https://run.example", pathname: "/w/forma/brain/1" };
    for (const text of ["12", "12?view=all", "12/#comment", "12/"]) {
      expect(pastedIssue(` https://run.example/w/forma/issues/${text}\n`, here)).toBe(12);
    }
    for (const text of [
      "12",
      "https://run.example/w/forma/issues",
      "https://run.example/w/forma/issues/12 and more",
      "See https://run.example/w/forma/issues/12",
      "https://run.example/w/other/issues/12",
      "https://other.example/w/forma/issues/12",
      "https://run.example/w/forma/brain/12",
    ]) {
      expect(pastedIssue(text, here)).toBeUndefined();
    }
  });
});
