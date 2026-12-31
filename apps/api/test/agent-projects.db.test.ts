import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { Assignment, CreateProjectInput, Project } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, jay, onlyCard, owner, team } from "./cards.ts";
import { addIssue, addPage, join, person, read, untilRead, untilRun } from "./harness.ts";
import type { Person, Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const find = (words?: string): Call => ({
  name: "find_projects",
  input: { kind: "project", words },
});
const open = (projectId: string): Call => ({
  name: "read_project",
  input: { kind: "project", id: projectId },
});
const create = (input: object): Call => ({
  name: "create_project",
  input: { kind: "project", ...input },
});
const change = (projectId: string, to: object): Call => ({
  name: "change_project",
  input: { kind: "project", id: projectId, change: to },
});
const changeIssue = (issue: number, input: object): Call => ({
  name: "change_issue",
  input: { issue: String(issue), ...input },
});

const add = (workspaceId: string, name: string, input: Partial<CreateProjectInput> = {}) =>
  owner.ask(
    api.projects.create,
    { workspaceId },
    {
      id: randomUUID(),
      name,
      summary: null,
      leadId: null,
      status: "backlog",
      startOn: null,
      targetOn: null,
      companyId: null,
      ...input,
    },
  );
const addMilestone = async (workspaceId: string, projectId: string, name: string) => {
  const id = randomUUID();
  const to = { name, dueOn: "2027-01-08" };
  await owner.ask(
    api.projects.change,
    { workspaceId, projectId },
    { property: "milestone", id, from: null, to },
  );
  return id;
};
const projectNow = (who: Person, workspaceId: string, projectId: string): Promise<Project> =>
  who.ask(api.projects.read, { workspaceId, projectId }, null);
const list = (workspaceId: string) => owner.ask(api.projects.list, { workspaceId }, null);
const issuesNow = async (workspaceId: string) =>
  new Map(
    (await owner.ask(api.issues.list, { workspaceId }, { since: null })).issues.map((issue) => [
      issue.title,
      issue,
    ]),
  );
const move = (workspaceId: string, number: number, from: Assignment, to: Assignment) =>
  owner.ask(
    api.issues.change,
    { workspaceId, number: String(number) },
    { property: "project", from, to },
  );
const within = (projectId: string, milestoneId: string | null = null) => ({
  projectId,
  milestoneId,
});

/** What a person reads of each call. */
async function results(target: Target) {
  const { events } = await read(owner, target);
  const all = await Promise.all(
    events
      .filter(({ kind }) => kind === "step" || kind === "result")
      .map(({ position }) =>
        owner.ask(
          api.conversations.readStepResults,
          { ...target, position: String(position) },
          null,
        ),
      ),
  );
  return all.flatMap((it) => it.results);
}

/** A team whose agent makes these calls in one step, and what each of them gave. */
async function desk() {
  const { ask, ...rest } = await team();
  const start = async (...tools: Array<Call>) => {
    const target = await ask(calls(...tools));
    await untilRun(owner, target, "complete");
    return target;
  };
  return { ...rest, start, run: async (...tools: Array<Call>) => results(await start(...tools)) };
}

describe.concurrent("tools for projects", () => {
  it("find projects by their words, by what they say, or all by name", async () => {
    const { workspaceId, start } = await desk();
    const paid = "Customers pay without their card";
    const billing = await add(workspaceId, "Billing v2", { summary: paid, status: "in_progress" });
    await add(workspaceId, "App");
    const old = await add(workspaceId, "Old billing");
    await owner.ask(api.projects.trash, { workspaceId, projectId: old.id }, null);
    await addIssue(owner, workspaceId, { assignment: within(billing.id), status: "done" });
    await addIssue(owner, workspaceId, { assignment: within(billing.id) });
    await untilRead();
    const target = await start(find("billing"), find("purchases and money"), find(), find("zebra"));
    const line = "- **Billing v2** · In progress · No update yet · 1 of 2 issues";
    await expect(results(target)).resolves.toEqual([
      line,
      line,
      `- **App** · Backlog · No update yet · 0 of 0 issues\n${line}`,
      "It found none.",
    ]);
    const { events } = await read(owner, target);
    expect(events.flatMap((it) => (it.kind === "step" ? it.lookups : []))).toEqual([
      { kind: "projects", of: "project", query: "billing", filter: [], found: 1 },
      { kind: "projects", of: "project", query: "purchases and money", filter: [], found: 1 },
      { kind: "projects", of: "project", query: null, filter: [], found: 2 },
      { kind: "projects", of: "project", query: "zebra", filter: [], found: 0 },
    ]);
  });

  it("count all that fit the words, also those that do not come", async () => {
    const { workspaceId, start } = await desk();
    for (let count = 1; count <= 22; count++) {
      await add(workspaceId, `Billing ${count}`);
    }
    await add(workspaceId, "App");
    const target = await start(find('"billing"'), find());
    const { events } = await read(owner, target);
    expect(events.flatMap((it) => (it.kind === "step" ? it.lookups : []))).toEqual([
      { kind: "projects", of: "project", query: '"billing"', filter: [], found: 22 },
      { kind: "projects", of: "project", query: null, filter: [], found: 23 },
    ]);
    const [some] = await results(target);
    expect(some!.match(/\*\*Billing/gu)).toHaveLength(20);
  });

  it("say that a milestone is complete, also when all of it was canceled", async () => {
    const { workspaceId, run } = await desk();
    const { id } = await add(workspaceId, "App");
    const beta = await addMilestone(workspaceId, id, "Beta");
    await addMilestone(workspaceId, id, "Release");
    await addIssue(owner, workspaceId, { assignment: within(id, beta), status: "canceled" });
    const [shown] = await run(open(id));
    expect(shown).toContain("- **Beta** · 2027-01-08 · 0 of 0 issues · Complete\n");
    expect(shown).toContain("- **Release** · 2027-01-08 · 0 of 0 issues\n");
  });

  it("create a project with its home under the name of the agent, for everyone", async () => {
    const { workspaceId, create: createAgent, ask } = await team();
    const agentId = await createAgent("Notes", { kind: "private" });
    const input = {
      name: "Mobile launch",
      summary: "The app in both stores",
      lead: "jay",
      status: "planned",
      start: "2027-01-05",
      target: "2027-03-01",
    };
    const target = await ask(calls(create(input)), agentId, owner, false);
    await untilRun(owner, target, "complete");
    const [saved] = await list(workspaceId);
    const project = await projectNow(jay, workspaceId, saved!.id);
    expect(project).toMatchObject({
      name: input.name,
      summary: input.summary,
      lead: { userId: jay.id },
      status: "planned",
      startOn: input.start,
      targetOn: input.target,
      home: { title: input.name },
      activity: [{ kind: "created", by: { name: "Notes" } }],
    });
    await expect(
      jay.ask(api.pages.read, { workspaceId, pageId: project.home!.id }, null),
    ).resolves.toMatchObject({ access: { kind: "everyone" }, lastEdit: { by: { name: "Notes" } } });
    const { events } = await read(owner, target);
    expect(events.flatMap((it) => (it.kind === "result" ? [it.change] : []))).toEqual([
      {
        kind: "project",
        did: "created",
        text: "Created the project “Mobile launch”.",
        project: { kind: "project", id: project.id, name: input.name },
      },
    ]);
  });

  it("save nothing when something about a project is wrong", async () => {
    const { workspaceId, run } = await desk();
    const { id } = await add(workspaceId, "App");
    const gone = await add(workspaceId, "Gone");
    await owner.ask(api.projects.trash, { workspaceId, projectId: gone.id }, null);
    const unknown = randomUUID();
    const said = await run(
      create({ name: " " }),
      create({ name: "Web", lead: "Nobody" }),
      create({ name: "Web", target: "soon" }),
      change(gone.id, { property: "status", to: "completed" }),
      change("App", { property: "status", to: "completed" }),
      change(id, { property: "milestone", to: { name: "Beta" } }),
      change(id, { property: "milestone", id: unknown, to: null }),
      change(id, { property: "page", pageId: unknown }),
      change(id, { property: "web", url: "mailto:ana@example.com", title: "Ana" }),
      change(id, { property: "name", to: "App" }),
      open(gone.id),
    );
    expect(said).toHaveLength(11);
    for (const [index, words] of [
      "Enter a name.",
      "no member called “Nobody”",
      "date",
      `no project with the ID “${gone.id}”`,
      "no project with the ID “App”",
      "date",
      `no milestone with the ID “${unknown}”`,
      "There is no page with this ID.",
      "Enter an address",
    ].entries()) {
      const answer = said.find((it) => it.includes(words) && it.endsWith("Nothing was saved."));
      expect(answer, `${index}: ${words}\n${said.join("\n")}`).toBeDefined();
    }
    expect(said).toContain("“App” is already so. Nothing was changed.");
    expect((await list(workspaceId)).map(({ name }) => name)).toEqual(["App"]);
    await expect(projectNow(owner, workspaceId, id)).resolves.toMatchObject({
      status: "backlog",
      milestoneDetails: [],
      links: [],
      activity: [{ kind: "created" }],
    });
  });

  it("change one thing at a time, and leave the rest as it is", async () => {
    const { workspaceId, run } = await desk();
    const { id } = await add(workspaceId, "App", { leadId: jay.id, summary: "Old" });
    const beta = await addMilestone(workspaceId, id, "Beta");
    const plan = await addPage(owner, workspaceId, { title: "Plan" });
    const said = await run(
      change(id, { property: "name", to: "Mobile" }),
      change(id, { property: "summary", to: null }),
      change(id, { property: "lead", to: "mira" }),
      change(id, { property: "status", to: "in_progress" }),
      change(id, { property: "target", to: "2027-03-01" }),
      change(id, { property: "milestone", to: { name: "Release", due: "2027-02-01" } }),
      change(id, { property: "milestone", id: beta, to: { due: "2027-01-20" } }),
      change(id, { property: "page", pageId: plan.id }),
      change(id, { property: "web", url: "https://example.com", title: "Shop" }),
    );
    expect(said).toEqual([
      "Changed the project “App”: name App → Mobile.",
      "Changed the project “Mobile”: summary Old → No summary.",
      "Changed the project “Mobile”: lead Jay → Mira.",
      "Changed the project “Mobile”: status Backlog → In progress.",
      "Changed the project “Mobile”: target No day → 2027-03-01.",
      "Changed the project “Mobile”: milestone Release, 2027-02-01.",
      "Changed the project “Mobile”: milestone Beta, 2027-01-08 → Beta, 2027-01-20.",
      `Changed the project “Mobile”: page <page:${plan.id}>.`,
      "Changed the project “Mobile”: link Shop, https://example.com/.",
    ]);
    const project = await projectNow(owner, workspaceId, id);
    expect(project).toMatchObject({
      name: "Mobile",
      summary: null,
      lead: { userId: owner.id },
      status: "in_progress",
      startOn: null,
      targetOn: "2027-03-01",
      milestoneDetails: [
        { id: beta, name: "Beta", dueOn: "2027-01-20" },
        { name: "Release", dueOn: "2027-02-01" },
      ],
      links: [{ pageId: plan.id }, { url: "https://example.com/" }],
    });
    expect(new Set(project.activity.slice(1).map(({ by }) => by.name))).toEqual(
      new Set(["Research"]),
    );

    const [shown] = await run(open(id));
    expect(shown).toBe(
      [
        "In progress · Mira · until 2027-03-01 · 0 of 0 issues",
        [
          "- **Beta** · 2027-01-20 · 0 of 0 issues",
          "- **Release** · 2027-02-01 · 0 of 0 issues",
          `- <page:${project.home!.id}>`,
          `- <page:${plan.id}>`,
          "- [Shop](https://example.com/)",
        ].join("\n"),
      ].join("\n\n"),
    );
    const removed = await run(
      ...project.links.map((link) => change(id, { property: "unlink", id: link.id })),
      change(id, { property: "milestone", id: beta, to: null }),
    );
    expect(removed).toEqual([
      `Changed the project “Mobile”: no longer linked <page:${plan.id}>.`,
      "Changed the project “Mobile”: no longer linked Shop, https://example.com/.",
      "Changed the project “Mobile”: no longer a milestone Beta, 2027-01-20.",
    ]);
    await expect(projectNow(owner, workspaceId, id)).resolves.toMatchObject({
      links: [],
      milestoneDetails: [{ name: "Release" }],
      home: { id: project.home!.id },
    });
  });

  it("say nothing of a page that the agent cannot open", async () => {
    const { workspaceId, start } = await desk();
    const { id, home } = await add(workspaceId, "App");
    const secret = await addPage(owner, workspaceId, {
      title: "Finance",
      access: { kind: "selected", readerIds: [], roleIds: [] },
    });
    await owner.ask(
      api.projects.change,
      { workspaceId, projectId: id },
      { property: "link", to: { kind: "page", pageId: secret.id } },
    );
    const target = await start(
      open(id),
      change(id, { property: "page", pageId: secret.id }),
      find("Finance"),
    );
    const said = await results(target);
    expect(said).toContain(`Backlog · 0 of 0 issues\n\n- <page:${home!.id}>`);
    expect(said).toContain("There is no page with this ID. Nothing was saved.");
    expect(said.join("\n")).not.toContain("Finance");
  });

  it("show a card under Ask that says all of it, and do nothing when that is no longer so", async () => {
    const { workspaceId, agentId, setRule, start } = await desk();
    for (const tool of ["create_project", "change_project"]) {
      await setRule("ask", "on", agentId, tool);
    }
    const contentOf = (requestId: string) =>
      jay.ask(api.requests.readContent, { workspaceId, requestId }, null);
    const offered = await start(create({ name: "App", lead: "Jay" }));
    const first = await onlyCard(offered);
    expect(first.title).toBe("Create the project “App”");
    await expect(contentOf(first.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Summary", value: "No summary" },
        { name: "Status", value: "Backlog" },
        { name: "Lead", value: "Jay" },
        { name: "Customer", value: "No customer" },
        { name: "Start", value: "No day" },
        { name: "Target", value: "No day" },
        { name: "Home page", value: "A new page that everyone can read" },
      ],
    });
    await expect(list(workspaceId)).resolves.toEqual([]);
    await allow(owner, offered, first);
    await untilRun(owner, offered, "complete");
    const [project] = await list(workspaceId);
    expect(project).toMatchObject({ name: "App", lead: { name: "Jay" } });

    const id = project!.id;
    const beta = await addMilestone(workspaceId, id, "Beta");
    await addIssue(owner, workspaceId, { assignment: within(id, beta) });
    const removing = await start(change(id, { property: "milestone", id: beta, to: null }));
    const second = await onlyCard(removing);
    await expect(contentOf(second.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "No longer a milestone", value: "Beta, 2027-01-08" },
        { name: "Issues that lose it", value: "1" },
      ],
    });
    const milestone = { name: "Beta", dueOn: "2027-01-08" };
    await jay.ask(
      api.projects.change,
      { workspaceId, projectId: id },
      { property: "milestone", id: beta, from: milestone, to: { ...milestone, name: "Release" } },
    );
    await allow(owner, removing, second);
    await untilRun(owner, removing, "complete");
    await expect(projectNow(owner, workspaceId, id)).resolves.toMatchObject({
      milestoneDetails: [{ id: beta, name: "Release" }],
    });
  });

  it("change no project for a lead who shares the name of the one who was meant", async () => {
    const { workspaceId, agentId, setRule, start } = await desk();
    const { id } = await add(workspaceId, "App");
    await setRule("ask", "on", agentId, "change_project");
    const kim = await person("Kim");
    await join(owner, workspaceId, kim);
    const asked = await start(change(id, { property: "lead", to: "Kim" }));
    const card = await onlyCard(asked);
    await owner.ask(api.people.remove, { workspaceId, userId: kim.id }, null);
    await join(owner, workspaceId, await person("Kim"));
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(projectNow(owner, workspaceId, id)).resolves.toMatchObject({ lead: null });
  });
});

describe.concurrent("tools for issues, in projects", () => {
  it("take nobody off an issue who shares the name of the one on the card", async () => {
    const { workspaceId, agentId, setRule, start } = await desk();
    await setRule("ask", "on", agentId, "change_issue");
    const [kim, namesake] = [await person("Kim"), await person("Kim")];
    await join(owner, workspaceId, kim);
    await join(owner, workspaceId, namesake);
    const { number } = await addIssue(owner, workspaceId, { assigneeId: kim.id });
    const asked = await start(changeIssue(number, { assignee: null }));
    const card = await onlyCard(asked);
    const at = { workspaceId, number: String(number) };
    const change = { property: "assignee", from: kim.id, to: namesake.id } as const;
    await owner.ask(api.issues.change, at, change);
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(owner.ask(api.issues.read, at, null)).resolves.toMatchObject({
      assignee: { userId: namesake.id },
    });
  });

  it("put an issue into a project and a milestone, move it and take it out", async () => {
    const { workspaceId, run } = await desk();
    const [app, web] = [await add(workspaceId, "App"), await add(workspaceId, "Web")];
    const beta = await addMilestone(workspaceId, app.id, "Beta");
    const { number } = await addIssue(owner, workspaceId, {
      title: "Parent",
      assignment: within(app.id, beta),
    });
    await run(
      { name: "create_issue", input: { title: "Placed", project: app.id, milestone: beta } },
      { name: "create_issue", input: { title: "Below", parent: String(number) } },
      {
        name: "create_issue",
        input: { title: "Alone", parent: String(number), project: null },
      },
    );
    const made = await issuesNow(workspaceId);
    expect(made.get("Placed")).toMatchObject({ assignment: within(app.id, beta) });
    // A part gets the project of its parent, and no milestone.
    expect(made.get("Below")).toMatchObject({ assignment: within(app.id) });
    expect(made.get("Alone")).toMatchObject({ assignment: null });

    const placed = made.get("Placed")!.number;
    const said = await run(
      changeIssue(placed, { title: "Kept" }),
      changeIssue(placed, { milestone: null }),
      changeIssue(placed, { milestone: beta }),
      changeIssue(placed, { project: web.id }),
      changeIssue(placed, { milestone: beta }),
      changeIssue(placed, { project: randomUUID() }),
      changeIssue(placed, { project: null }),
      changeIssue(placed, { milestone: beta }),
    );
    expect(
      said.map((it) => /Nothing was saved|: project .*(?=\.$)/u.exec(it)?.[0] ?? null),
    ).toEqual([
      null,
      ": project App, Beta → App, No milestone",
      ": project App, No milestone → App, Beta",
      ": project App, Beta → Web, No milestone",
      "Nothing was saved",
      "Nothing was saved",
      ": project Web, No milestone → No project",
      "Nothing was saved",
    ]);
  });

  it("find an issue of a project behind many newer ones that are in none", async () => {
    const { workspaceId, run } = await desk();
    const { id } = await add(workspaceId, "App");
    await addIssue(owner, workspaceId, { title: "Invoice of the app", assignment: within(id) });
    for (let count = 0; count < 21; count++) {
      await addIssue(owner, workspaceId, { title: `Invoice ${count}` });
    }
    const only = expect.stringMatching(/^- \[\S+ Invoice of the app\]\(issue:1\) .*$/u);
    await expect(
      run(
        { name: "find_issues", input: { project: [id] } },
        { name: "find_issues", input: { words: "invoice", project: [id] } },
      ),
    ).resolves.toEqual([only, only]);
  });

  it("move no issue that went to another project of the same name before someone allowed it", async () => {
    const { workspaceId, agentId, setRule, start } = await desk();
    const [one, other, web] = [
      await add(workspaceId, "Mobile"),
      await add(workspaceId, "Mobile"),
      await add(workspaceId, "Web"),
    ];
    const { number } = await addIssue(owner, workspaceId, { assignment: within(one.id) });
    await setRule("ask", "on", agentId, "change_issue");
    const asked = await start(changeIssue(number, { project: web.id }));
    const card = await onlyCard(asked);
    await move(workspaceId, number, within(one.id), within(other.id));
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    expect((await issuesNow(workspaceId)).get("Invoice")).toMatchObject({
      assignment: within(other.id),
    });
  });

  it("change the priority of an issue whose project is in Trash, and lose nothing of its place", async () => {
    const { workspaceId, run } = await desk();
    const { id } = await add(workspaceId, "App");
    const beta = await addMilestone(workspaceId, id, "Beta");
    const { number } = await addIssue(owner, workspaceId, { assignment: within(id, beta) });
    await owner.ask(api.projects.trash, { workspaceId, projectId: id }, null);
    await run(changeIssue(number, { priority: "urgent" }));
    await owner.ask(api.projects.restore, { workspaceId, projectId: id }, null);
    expect((await issuesNow(workspaceId)).get("Invoice")).toMatchObject({
      priority: "urgent",
      assignment: within(id, beta),
    });
  });
});
