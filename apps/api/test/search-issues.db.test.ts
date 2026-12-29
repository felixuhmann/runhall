import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { IssueMatch } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addComment, addIssue, addPage, found, join, person, untilRead, work } from "./harness.ts";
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

  it("finds a project by its name and its summary, and never by what they were before", async () => {
    const workspaceId = await found(ana);
    const add = async (name: string, summary: string | null) => {
      const projectId = randomUUID();
      const days = { startOn: null, targetOn: null, companyId: null };
      await ana.ask(
        endpoints.createProject,
        { workspaceId },
        { id: projectId, name, summary, leadId: null, status: "backlog", ...days },
      );
      return { workspaceId, projectId };
    };
    const projectsFor = async (query: string) =>
      (await search(workspaceId, query)).projects.map(({ name }) => name);
    const billing = await add("Billing v2", "Customers pay without their card");
    await add("Bakery", null);
    // Its home has the name as its title too, so people find both.
    expect((await search(workspaceId, "billing")).pages.map(({ title }) => title)).toEqual([
      "Billing v2",
    ]);
    await expect(projectsFor("billing")).resolves.toEqual(["Billing v2"]);
    await untilRead();
    for (const query of ["biling", "customers", "purchases and money"]) {
      expect((await projectsFor(query))[0]).toBe("Billing v2");
    }
    await ana.ask(endpoints.changeProject, billing, {
      property: "name",
      from: "Billing v2",
      to: "Invoices",
    });
    // The quotes ask for the word itself, because the meaning is still close.
    await expect(projectsFor('"billing"')).resolves.toEqual([]);
    await expect(projectsFor('"invoices"')).resolves.toEqual(["Invoices"]);
    await expect(
      ana.ask(endpoints.search, { workspaceId: await found(ana) }, { query: "invoices" }),
    ).resolves.toMatchObject({ projects: [] });
    await ana.ask(endpoints.trashProject, billing, null);
    await expect(projectsFor('"invoices"')).resolves.toEqual([]);
    await ana.ask(endpoints.restoreProject, billing, null);
    await expect(projectsFor('"invoices"')).resolves.toEqual(["Invoices"]);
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

  it("finds an issue once by what its comments say, as they are now", async () => {
    const workspaceId = await found(ana);
    const { number } = await addIssue(ana, workspaceId, { title: "Quiet", body: "Nothing yet." });
    const here = { workspaceId, number };
    const reason = await addComment(ana, here, LATE.body);
    await addComment(ana, here, "The provider will call.", reason);
    const other = await addComment(ana, here, LATE.body);
    await addIssue(ana, workspaceId, { title: "Loud", body: "The provider sings." });
    const both = await issuesFor(workspaceId, "provider");
    expect(both.toSorted()).toEqual(["Loud", "Quiet"]);
    const { issues } = await search(workspaceId, "seconds");
    expect(issues.map((it) => [it.title, words(it)])).toEqual([["Quiet", LATE.body]]);
    await untilRead();
    await expect(issuesFor(workspaceId, PARAPHRASE)).resolves.toEqual(["Quiet"]);
    const { issues: exact } = await search(workspaceId, "FOR-1");
    expect(exact.map((it) => [it.number, it.isExact, words(it)])).toEqual([
      [number, true, "Nothing yet."],
    ]);

    // Saving the issue leaves what the comments say, and each comment has its own passages.
    const saved = { title: "Silent", body: LATE.body, baseRevision: 1 };
    const { revision } = await ana.ask(endpoints.saveIssueText, at(workspaceId, number), saved);
    await expect(issuesFor(workspaceId, "call")).resolves.toEqual(["Silent"]);
    const emptied = { title: "Silent", body: "", baseRevision: revision };
    await ana.ask(endpoints.saveIssueText, at(workspaceId, number), emptied);
    const comment = (commentId: string) => ({ ...at(workspaceId, number), commentId });
    await ana.ask(endpoints.deleteComment, comment(other), null);
    await expect(issuesFor(workspaceId, "seconds")).resolves.toEqual(["Silent"]);
    await ana.ask(endpoints.editComment, comment(reason), { body: "It bakes rye bread." });
    // What is left can still be the closest in meaning, but the words of before are gone.
    await untilRead();
    for (const query of ["seconds", PARAPHRASE]) {
      expect((await search(workspaceId, query)).issues.map(words)).not.toContain(LATE.body);
    }
    await expect(issuesFor(workspaceId, "rye")).resolves.toEqual(["Silent"]);
    await ana.ask(endpoints.trashIssue, at(workspaceId, number), null);
    await expect(issuesFor(workspaceId, "rye")).resolves.toEqual([]);
    await ana.ask(endpoints.restoreIssue, at(workspaceId, number), null);
    await expect(issuesFor(workspaceId, "rye")).resolves.toEqual(["Silent"]);
  });

  it("shows the name of whoever a comment mentions", async () => {
    const workspaceId = await found(ana);
    const jay = await person("Jay Park");
    await join(ana, workspaceId, jay);
    const { number } = await addIssue(ana, workspaceId, { title: "Quiet", body: "" });
    await addComment(ana, { workspaceId, number }, `The bank waits for <person:${jay.id}>.`);
    const { issues } = await search(workspaceId, "bank");
    expect(issues.map(words)).toEqual(["The bank waits for @Jay Park."]);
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
