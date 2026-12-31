import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { CreateProjectInput, ProjectKind } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, jay, onlyCard, owner, team } from "./cards.ts";
import { join, person, read, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const find = (kind: ProjectKind, words?: string): Call => ({
  name: "find_projects",
  input: { kind, words },
});
const open = (kind: ProjectKind, id: string): Call => ({
  name: "read_project",
  input: { kind, id },
});
const change = (kind: ProjectKind, id: string, to: object): Call => ({
  name: "change_project",
  input: { kind, id, change: to },
});
const post = (kind: ProjectKind, id: string, text = "The store takes a week."): Call => ({
  name: "post_update",
  input: { kind, id, health: "at_risk", text },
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
  const { ask, workspaceId, ...rest } = await team();
  const start = async (...tools: Array<Call>) => {
    const target = await ask(calls(...tools));
    await untilRun(owner, target, "complete");
    return target;
  };
  const add = (kind: ProjectKind, name: string, input: Partial<CreateProjectInput> = {}) => {
    const values = {
      id: randomUUID(),
      name,
      summary: null,
      leadId: null,
      status: "in_progress",
      startOn: null,
      targetOn: null,
      companyId: null,
      ...input,
    } satisfies CreateProjectInput;
    return kind === "project"
      ? owner.ask(api.projects.create, { workspaceId }, values)
      : owner.ask(api.objectives.create, { workspaceId }, values);
  };
  return {
    ...rest,
    ask,
    workspaceId,
    add,
    start,
    run: async (...tools: Array<Call>) => results(await start(...tools)),
    objective: (objectiveId: string) =>
      owner.ask(api.objectives.read, { workspaceId, objectiveId }, null),
    updates: (projectId: string) =>
      owner.ask(api.projects.listUpdates, { workspaceId, projectId }, null),
  };
}

describe.concurrent("tools for objectives", () => {
  it("create one with an owner, give it projects and say how far it is", async () => {
    const { workspaceId, add, start, run, objective } = await desk();
    const [app, web] = [
      await add("project", "App", { status: "completed" }),
      await add("project", "Web"),
    ];
    const made = await start({
      name: "create_project",
      input: { kind: "objective", name: "Ten teams", lead: "Jay" },
    });
    const [{ id } = { id: "" }] = await owner.ask(api.objectives.list, { workspaceId }, null);
    const { events } = await read(owner, made);
    expect(events.flatMap((it) => (it.kind === "result" ? [it.change] : []))).toEqual([
      {
        kind: "project",
        did: "created",
        text: "Created the objective “Ten teams”.",
        project: { kind: "objective", id, name: "Ten teams" },
      },
    ]);
    const serve = (projectId: string, isServed = true) =>
      change("objective", id, { property: "project", projectId, isServed });
    await expect(run(serve(app.id), serve(web.id), serve(web.id))).resolves.toEqual([
      "Changed the objective “Ten teams”: adds the project App.",
      "Changed the objective “Ten teams”: adds the project Web.",
      "“Ten teams” is already so. Nothing was changed.",
    ]);
    const { home, ...shown } = await objective(id);
    expect(shown).toMatchObject({
      status: "in_progress",
      lead: { userId: jay.id },
      progress: { done: 1, of: 2 },
    });
    const line = "- **Ten teams** · Active · No update yet · 1 of 2 projects";
    await expect(
      run(find("objective"), find("objective", "teams"), find("project", '"teams"')),
    ).resolves.toEqual([line, line, "It found none."]);
    const [opened, project] = await run(open("objective", id), open("project", app.id));
    expect(opened).toBe(
      [
        "Active · Jay · 1 of 2 projects",
        [
          "- **App** · Completed · No update yet · 0 of 0 issues",
          "- **Web** · In progress · No update yet · 0 of 0 issues",
          `- <page:${home!.id}>`,
        ].join("\n"),
      ].join("\n\n"),
    );
    expect(project).toContain("- Serves **Ten teams**");
    await expect(run(serve(web.id, false))).resolves.toEqual([
      "Changed the objective “Ten teams”: removes the project Web.",
    ]);
  });

  it("refuse what belongs to the other kind, and save nothing", async () => {
    const { add, run, objective } = await desk();
    const [app, teams] = [await add("project", "App"), await add("objective", "Ten teams")];
    const unknown = randomUUID();
    const milestone = { property: "milestone", to: { name: "Beta", due: "2027-01-08" } };
    const web = { property: "web", url: "https://example.com", title: "Shop" };
    const only =
      "Only a project has a customer, milestones and links. An objective has a home and projects. Nothing was saved.";
    const said = await run(
      change("objective", teams.id, milestone),
      change("objective", teams.id, web),
      change("objective", teams.id, { property: "customer", to: unknown }),
      change("objective", teams.id, { property: "unlink", id: unknown }),
      change("project", app.id, { property: "project", projectId: app.id, isServed: true }),
      change("objective", teams.id, { property: "project", projectId: unknown, isServed: true }),
      change("objective", teams.id, { property: "project", projectId: teams.id, isServed: true }),
      change("project", teams.id, { property: "status", to: "completed" }),
      post("project", teams.id),
      post("objective", app.id),
      post("project", app.id, " "),
      open("objective", app.id),
    );
    expect(said.filter((it) => it === only)).toHaveLength(4);
    expect(said).toContain(
      "A project has no projects. Change the objective that it serves. Nothing was saved.",
    );
    expect(said.filter((it) => it.includes(`no project with the ID “${teams.id}”`))).toHaveLength(
      3,
    );
    expect(said.filter((it) => it.includes(`no project with the ID “${unknown}”`))).toHaveLength(1);
    expect(said.filter((it) => it.includes(`no objective with the ID “${app.id}”`))).toHaveLength(
      2,
    );
    expect(said).toContain("Write an update. Nothing was saved.");
    await expect(objective(teams.id)).resolves.toMatchObject({
      status: "in_progress",
      projects: [],
      latest: null,
      activity: [{ kind: "created" }],
    });
  });

  it("post an update under the name of the agent, with the way to its thread", async () => {
    const { workspaceId, agentId, add, start, run, updates } = await desk();
    const app = await add("project", "App");
    const target = await start(post("project", app.id));
    await expect(results(target)).resolves.toEqual([
      "Posted an update on the project “App”: At risk.",
    ]);
    await expect(updates(app.id)).resolves.toMatchObject([
      {
        health: "at_risk",
        body: "The store takes a week.",
        by: { name: "Research", face: "📊" },
        thread: { agentId, conversationId: target.conversationId },
      },
    ]);
    const [listed, opened] = await run(find("project"), open("project", app.id));
    expect(listed).toBe("- **App** · In progress · At risk · 0 of 0 issues");
    expect(opened).toContain("**At risk** · Research\n\nThe store takes a week.");
    // An Only me thread stays closed to others, and the update does not.
    const mine = await owner.ask(api.projects.list, { workspaceId }, null);
    expect(mine[0]?.latest).toMatchObject({ health: "at_risk", by: { name: "Research" } });
  });

  it("tell nobody of a thread that they cannot open", async () => {
    const { workspaceId, create, ask, add } = await desk();
    const app = await add("project", "App");
    const agentId = await create("Notes", { kind: "private" });
    const target = await ask(calls(post("project", app.id)), agentId, owner, false);
    await untilRun(owner, target, "complete");
    const asked = { workspaceId, projectId: app.id };
    const [forJay] = await jay.ask(api.projects.listUpdates, asked, null);
    expect(forJay).toMatchObject({ by: { name: "Notes" }, thread: null });
    const [forOwner] = await owner.ask(api.projects.listUpdates, asked, null);
    expect(forOwner?.thread).toEqual({ agentId, conversationId: target.conversationId });
  });

  it("show the health and the words on a card under Ask, and do nothing when they are off", async () => {
    const { workspaceId, agentId, setRule, add, start, updates } = await desk();
    const app = await add("project", "App");
    await setRule("ask", "on", agentId, "post_update");
    const asked = await start(post("project", app.id));
    const card = await onlyCard(asked);
    expect(card.title).toBe("Post an update on the project “App”");
    await expect(
      jay.ask(api.requests.readContent, { workspaceId, requestId: card.id }, null),
    ).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Health", value: "At risk" },
        { name: "Update", value: "The store takes a week." },
        { name: "Readers", value: "Everyone in the workspace. Nobody can change or delete it." },
      ],
    });
    await expect(updates(app.id)).resolves.toEqual([]);
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(updates(app.id)).resolves.toHaveLength(1);

    await setRule("off", "ask", agentId, "post_update");
    await start(post("project", app.id));
    await expect(updates(app.id)).resolves.toHaveLength(1);
  });

  it("make no other person the owner who shares the name of the one who was meant", async () => {
    const { workspaceId, agentId, setRule, add, start, objective } = await desk();
    const { id } = await add("objective", "Ten teams");
    await setRule("ask", "on", agentId, "change_project");
    const kim = await person("Kim");
    await join(owner, workspaceId, kim);
    const asked = await start(change("objective", id, { property: "lead", to: "Kim" }));
    const card = await onlyCard(asked);
    await expect(
      jay.ask(api.requests.readContent, { workspaceId, requestId: card.id }, null),
    ).resolves.toEqual({ kind: "fields", fields: [{ name: "Owner", value: "No owner → Kim" }] });
    await owner.ask(api.people.remove, { workspaceId, userId: kim.id }, null);
    await join(owner, workspaceId, await person("Kim"));
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(objective(id)).resolves.toMatchObject({ lead: null });
  });
});
