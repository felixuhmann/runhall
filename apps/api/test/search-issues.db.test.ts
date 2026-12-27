import { endpoints } from "@company/shared";
import type { IssueMatch } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addIssue, addPage, found, person, untilRead, work } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;

beforeAll(async () => {
  ana = await person("Ana");
  await work();
});

const LATE = {
  title: "Checkout is late",
  body: "The payment provider needs 9 seconds to answer.",
};
/** It has none of the words of the issue, so only the meaning finds it. */
const PARAPHRASE = "Why do customers wait so long when they buy something?";

const search = (workspaceId: string, query: string) =>
  ana.ask(endpoints.search, { workspaceId }, { query });
const issuesFor = async (workspaceId: string, query: string) =>
  (await search(workspaceId, query)).issues.map(({ title }) => title);
const words = ({ snippet }: Pick<IssueMatch, "snippet">) =>
  snippet.map(({ text }) => text).join("");
const at = (workspaceId: string, number: number) => ({ workspaceId, number: String(number) });

describe.concurrent("search", () => {
  it("finds an issue by its words at once, and by what it says once the worker has read it", async () => {
    const workspaceId = await found(ana);
    const { number } = await addIssue(ana, workspaceId, LATE);
    const { issues } = await search(workspaceId, "provider");
    expect(issues).toMatchObject([{ number, title: LATE.title, isExact: false }]);
    expect(issues[0]?.snippet).toContainEqual({ text: "provider", hit: true });
    await untilRead();
    for (const query of [PARAPHRASE, "chekout", "check"]) {
      await expect(issuesFor(workspaceId, query)).resolves.toEqual([LATE.title]);
    }
    await ana.ask(endpoints.saveIssueText, at(workspaceId, number), {
      title: "Bakery",
      body: "It bakes rye bread.",
      baseRevision: 1,
    });
    for (const query of ["provider", "checkout", PARAPHRASE]) {
      await expect(issuesFor(workspaceId, query)).resolves.toEqual([]);
    }
    await expect(issuesFor(workspaceId, "rye")).resolves.toEqual(["Bakery"]);
    await expect(issuesFor(await found(ana), "rye")).resolves.toEqual([]);
  });

  it("puts the issue with this number first, by any spelling of its key", async () => {
    const workspaceId = await found(ana);
    const { number } = await addIssue(ana, workspaceId, { title: "Quiet", body: "" });
    const mentions = { title: "FOR-1", body: "FOR-1 waits for FOR-1." };
    await addIssue(ana, workspaceId, mentions);
    await Promise.all([1, 2, 3].map(() => addPage(ana, workspaceId, mentions)));
    await untilRead();
    for (const query of ["FOR-1", "for-1", " #1 "]) {
      const { issues } = await search(workspaceId, query);
      expect(issues[0]).toMatchObject({ number, isExact: true, snippet: [] });
      expect(issues.filter(({ isExact }) => isExact)).toHaveLength(1);
    }
    const { issues: listed, pages } = await search(workspaceId, "FOR-1");
    expect(listed.map((it) => it.number)).toEqual([1, 2]);
    expect(pages).toHaveLength(3);
    // A bare number is a word, and so is a key of another team or one that nobody has yet.
    for (const query of ["1", "ABC-1", "FOR-99", "FOR-1 waits"]) {
      const { issues } = await search(workspaceId, query);
      expect(issues.filter(({ isExact }) => isExact)).toEqual([]);
    }
  });

  it("follows a new prefix, and leaves the old one to the words", async () => {
    const workspaceId = await found(ana);
    await addIssue(ana, workspaceId, LATE);
    const list = (since: string | null) => ana.ask(endpoints.issues, { workspaceId }, { since });
    const { cursor, issuePrefix: before } = await list(null);
    expect(before).toBe("FOR");
    const { name, timeZone } = await ana.ask(endpoints.workspace, { workspaceId }, null);
    await ana.ask(endpoints.editWorkspace, { workspaceId }, { name, timeZone, issuePrefix: "FRM" });
    await expect(list(cursor)).resolves.toMatchObject({ issuePrefix: "FRM" });
    const { issues, issuePrefix } = await search(workspaceId, "FRM-1");
    expect(issues).toMatchObject([{ number: 1, isExact: true }]);
    expect(issuePrefix).toBe("FRM");
    // Without words that fit, it says how the text begins.
    expect(issues.map(words)).toEqual([LATE.body]);
    await expect(issuesFor(workspaceId, "FOR-1")).resolves.toEqual([]);
  });

  it("shows 20 with the exact one among them", async () => {
    const workspaceId = await found(ana);
    await addIssue(ana, workspaceId, { title: "Quiet", body: "" });
    await Promise.all(
      Array.from({ length: 22 }, () => addIssue(ana, workspaceId, { title: "FOR-1", body: "" })),
    );
    const { issues } = await search(workspaceId, "FOR-1");
    expect(issues).toHaveLength(20);
    expect(issues[0]).toMatchObject({ number: 1, isExact: true });
  });

  it("follows an issue to Trash and back at once", async () => {
    const workspaceId = await found(ana);
    const { number } = await addIssue(ana, workspaceId, LATE);
    await untilRead();
    const queries = ["provider", "FOR-1", PARAPHRASE];
    await ana.ask(endpoints.trashIssue, at(workspaceId, number), null);
    for (const query of queries) {
      await expect(issuesFor(workspaceId, query)).resolves.toEqual([]);
    }
    await ana.ask(endpoints.restoreIssue, at(workspaceId, number), null);
    for (const query of queries) {
      await expect(issuesFor(workspaceId, query)).resolves.toEqual([LATE.title]);
    }
  });
});
