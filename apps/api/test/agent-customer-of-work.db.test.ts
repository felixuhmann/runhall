import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { CreateIssueInput } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, jay, onlyCard, owner, team } from "./cards.ts";
import { addIssue, read, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const findIssues = (input: object): Call => ({ name: "find_issues", input });
const createIssue = (input: object): Call => ({ name: "create_issue", input });
const changeIssue = (issue: number, input: object): Call => ({
  name: "change_issue",
  input: { issue: String(issue), ...input },
});
const findDeals = (input: object): Call => ({ name: "find_deals", input });
const findProjects = (input: object): Call => ({
  name: "find_projects",
  input: { kind: "project", ...input },
});
const createProject = (input: object): Call => ({
  name: "create_project",
  input: { kind: "project", ...input },
});
const changeProject = (id: string, to: string | null): Call => ({
  name: "change_project",
  input: { kind: "project", id, change: { property: "customer", to } },
});
const openCompany = (id: string): Call => ({
  name: "read_customer",
  input: { kind: "company", id },
});
const trash = (kind: string, id: string): Call => ({ name: "move_to_trash", input: { kind, id } });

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

/** Two companies, a project of the first one, and an agent that makes these calls in one step. */
async function desk() {
  const { ask, setRule, ...rest } = await team();
  const { workspaceId, agentId } = rest;
  const company = async (name: string) => {
    const { id } = await owner.ask(
      api.companies.create,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        website: null,
        about: null,
        relationship: "customer",
        ownerId: null,
        labelIds: [],
      },
    );
    return id;
  };
  const [northstar, halden] = [await company("Northstar"), await company("Halden Inc.")];
  const project = async (name: string, companyId: string | null) => {
    const { id } = await owner.ask(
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
        companyId,
      },
    );
    return id;
  };
  const pilot = await project("Pilot", northstar);
  const { stages } = await owner.ask(api.deals.list, { workspaceId }, null);
  const deal = async (name: string, companyId: string) => {
    const { id } = await owner.ask(
      api.deals.create,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        description: "",
        companyId,
        stageId: stages[0]!.id,
        ownerId: null,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
      },
    );
    return id;
  };
  const add = async (title: string, input: Partial<CreateIssueInput> = {}) =>
    (await addIssue(owner, workspaceId, { title, ...input })).number;
  const start = async (...tools: Array<Call>) => {
    const target = await ask(calls(...tools));
    await untilRun(owner, target, "complete");
    return target;
  };
  const issueNow = (number: number) =>
    owner.ask(api.issues.read, { workspaceId, number: String(number) }, null);
  const projectNow = (projectId: string) =>
    owner.ask(api.projects.read, { workspaceId, projectId }, null);
  const cardOf = async (target: Target) => {
    const { id } = await onlyCard(target);
    return {
      id,
      content: await jay.ask(api.requests.readContent, { workspaceId, requestId: id }, null),
    };
  };
  return {
    ...rest,
    northstar,
    halden,
    company,
    pilot,
    project,
    deal,
    add,
    start,
    run: async (...tools: Array<Call>) => results(await start(...tools)),
    askFor: (tool: string) => setRule("ask", "on", agentId, tool),
    issueNow,
    projectNow,
    cardOf,
  };
}
const within = (projectId: string) => ({ projectId, milestoneId: null });
/** The titles in a list of issues, or the names in one of projects. */
const namesIn = (list: string) =>
  [...list.matchAll(/^- (?:\[\S+ ([^\]]+)\]|\*\*([^*]+)\*\*)/gmu)]
    .map(([, title, name]) => title ?? name)
    .toSorted((one, other) => one!.localeCompare(other!));
const namesInOrder = (list: string) =>
  [...list.matchAll(/^- \*\*([^*]+)\*\*/gmu)].map(([, name]) => name);
const ofProject =
  "The project “Pilot” belongs to Northstar, and so do all its issues. Change its customer with change_project, or take the issue out of the project. Nothing was saved.";
const unknown = (id: string) =>
  `There is no company with the ID “${id}”. It may be in Trash. Look with find_customers. Nothing was saved.`;

describe.concurrent("tools for the customer of work", () => {
  it("find the issues of a customer, also those of its projects", async () => {
    const { northstar, halden, pilot, add, run } = await desk();
    await add("Placed", { assignment: within(pilot) });
    await add("Own", { companyId: northstar });
    await add("Other", { companyId: halden });
    await add("Plain");
    const missing = randomUUID();
    const said = await run(
      findIssues({ customer: [northstar] }),
      findIssues({ customer: ["none"] }),
      findIssues({ customer: [halden, "none"] }),
      findIssues({ customer: [missing] }),
    );
    expect(said.slice(0, 3).map(namesIn)).toEqual([
      ["Own", "Placed"],
      ["Plain"],
      ["Other", "Plain"],
    ]);
    expect(said[3]).toContain(`There is no company with the ID “${missing}”.`);
  });

  it("give an issue a customer, and refuse another one than that of its project", async () => {
    const { workspaceId, northstar, halden, pilot, project, add, run, issueNow } = await desk();
    const plain = await project("Plain", null);
    const parent = await add("Parent", { companyId: halden });
    const own = await add("Own");
    const placed = await add("Placed", { assignment: within(pilot) });
    const missing = randomUUID();
    const said = await run(
      changeIssue(own, { customer: halden }),
      changeIssue(own, { customer: missing }),
      changeIssue(placed, { customer: halden }),
      changeIssue(placed, { project: null, customer: halden }),
      changeIssue(own, { project: pilot }),
      createIssue({ title: "Below", parent: String(parent) }),
      createIssue({ title: "Refused", project: pilot, customer: halden }),
      createIssue({ title: "Made", customer: northstar }),
      createIssue({ title: "Inside", project: plain, customer: northstar }),
      createIssue({ title: "Below inside", project: plain, parent: String(parent) }),
      createIssue({ title: "Below placed", project: pilot, parent: String(parent) }),
      changeIssue(placed, { project: plain }),
      changeIssue(own, { customer: northstar }),
    );
    expect(said[0]).toMatch(/: customer No customer → Halden Inc\.$/u);
    expect(said[1]).toBe(unknown(missing));
    expect(said[2]).toBe(ofProject);
    expect(said[3]).toMatch(
      /: project Pilot, No milestone → No project, customer Northstar → Halden Inc\.$/u,
    );
    // Whoever moves an issue into a project reads which customer it has there.
    expect(said[4]).toMatch(
      /: project No project → Pilot, No milestone, customer Halden Inc\. → Northstar\.$/u,
    );
    expect(said[6]).toBe(ofProject);
    expect(said[11]).toMatch(/: project No project → Plain, No milestone\.$/u);
    expect(said[12]).toBe("FOR-2 is already so. Nothing was changed.");
    const { issues } = await owner.ask(api.issues.list, { workspaceId }, { since: null });
    expect(new Map(issues.map(({ title, companyId }) => [title, companyId]))).toEqual(
      new Map([
        ["Parent", halden],
        ["Own", halden],
        ["Placed", halden],
        ["Below", halden],
        ["Made", northstar],
        ["Inside", northstar],
        ["Below inside", halden],
        ["Below placed", null],
      ]),
    );
    await expect(issueNow(own)).resolves.toMatchObject({ customer: { name: "Northstar" } });
  });

  it("give an issue a deal, and refuse one of another customer than that of its project", async () => {
    const { workspaceId, northstar, halden, pilot, deal, add, run, issueNow } = await desk();
    const website = await deal("Website", halden);
    const parent = await add("Parent", { dealId: website });
    const [plain, placed] = [
      await add("Plain"),
      await add("Placed", { assignment: within(pilot) }),
    ];
    const missing = randomUUID();
    const clash =
      "The project Pilot belongs to Northstar and the deal Website to Halden Inc., so an issue cannot be in both. Nothing was saved.";
    const said = await run(
      changeIssue(plain, { deal: website, due: "2027-01-08" }),
      changeIssue(plain, { deal: missing }),
      changeIssue(plain, { project: pilot }),
      changeIssue(placed, { deal: website }),
      changeIssue(parent, { customer: northstar }),
      createIssue({ title: "Refused", project: pilot, deal: website }),
      createIssue({ title: "Call", deal: website, due: "2027-01-07" }),
      createIssue({ title: "Below", parent: String(parent) }),
      createIssue({ title: "Below placed", project: pilot, parent: String(parent) }),
      createIssue({ title: "Below other", customer: northstar, parent: String(parent) }),
      createIssue({ title: "Below without", deal: null, parent: String(parent) }),
    );
    const [ofWebsite, withoutDay, taken] = [
      ...(await run(findIssues({ deal: [website] }), findIssues({ deal: ["any"], due: ["none"] }))),
      ...(await run(changeIssue(plain, { deal: null }))),
    ];
    expect(said[0]).toMatch(
      /: due No day → 2027-01-08, deal No deal → Website, customer No customer → Halden Inc\.$/u,
    );
    expect(said[1]).toBe(
      `There is no deal with the ID “${missing}”. It may be in Trash. Look with find_deals. Nothing was saved.`,
    );
    expect(said[4]).toBe(
      "The deal “Website” belongs to Halden Inc., and so do all its issues. Change its customer with change_deal, or take the issue out of the deal. Nothing was saved.",
    );
    expect([said[2], said[3], said[5]]).toEqual([clash, clash, clash]);
    expect(namesIn(ofWebsite!)).toEqual(["Below", "Call", "Parent", "Plain"]);
    expect(namesIn(withoutDay!)).toEqual(["Below", "Parent"]);
    expect(taken).toMatch(/: deal Website → No deal, customer Halden Inc\. → No customer\.$/u);
    const { issues } = await owner.ask(api.issues.list, { workspaceId }, { since: null });
    expect(
      new Map(issues.map(({ title, dealId, companyId }) => [title, [dealId, companyId]])),
    ).toEqual(
      new Map([
        ["Parent", [website, null]],
        ["Plain", [null, null]],
        ["Placed", [null, null]],
        ["Call", [website, null]],
        ["Below", [website, null]],
        ["Below placed", [null, null]],
        ["Below other", [null, northstar]],
        ["Below without", [null, halden]],
      ]),
    );
    await expect(issueNow(placed)).resolves.toMatchObject({ customer: { name: "Northstar" } });
  });

  it("find deals by their follow-ups, and read those that are open", async () => {
    const { halden, deal, add, run } = await desk();
    const [website, shop] = [await deal("Website", halden), await deal("Shop", halden)];
    await deal("Audit", halden);
    await add("Send the contract", { dealId: website, dueOn: "2027-01-14" });
    await add("Call Tom", { dealId: website, dueOn: "2020-01-07" });
    await add("Sent the offer", { dealId: website, status: "done", dueOn: "2020-01-02" });
    await add("Ask for the logo", { dealId: shop });
    const said = await run(
      findDeals({ followUp: ["none"] }),
      findDeals({ followUp: ["overdue"] }),
      findDeals({ order: "followUp" }),
      { name: "read_deal", input: { id: website } },
      openCompany(halden),
    );
    expect(said.slice(0, 3).map(namesInOrder)).toEqual([
      ["Audit"],
      ["Website"],
      ["Website", "Shop", "Audit"],
    ]);
    expect(said[3]).toContain(
      "- FOR-2 Call Tom · 2020-01-07\n- FOR-1 Send the contract · 2027-01-14\n\n",
    );
    expect(said[3]).not.toContain("Sent the offer");
    expect(said[4]).toContain("- FOR-1 Send the contract · To do");
  });

  it("give a project a customer, find it by that, and never give one to an objective", async () => {
    const { northstar, halden, pilot, run, project, projectNow } = await desk();
    const plain = await project("Plain", null);
    const missing = randomUUID();
    const said = await run(
      findProjects({ customer: [northstar] }),
      findProjects({ customer: ["none"] }),
      findProjects({ customer: [northstar], words: "pilot plain" }),
      changeProject(plain, halden),
      changeProject(pilot, null),
      changeProject(pilot, missing),
      createProject({ name: "Second", customer: northstar }),
      { name: "create_project", input: { kind: "objective", name: "Ten", customer: northstar } },
    );
    expect(said.slice(0, 3).map(namesIn)).toEqual([["Pilot"], ["Plain"], ["Pilot"]]);
    expect(said[3]).toBe("Changed the project “Plain”: customer No customer → Halden Inc.");
    expect(said[4]).toBe("Changed the project “Pilot”: customer Northstar → No customer.");
    expect(said[5]).toBe(unknown(missing));
    expect(said[7]).toBe(
      "Only a project has a customer. An objective has none. Nothing was saved.",
    );
    await expect(projectNow(plain)).resolves.toMatchObject({ company: { name: "Halden Inc." } });
    await expect(projectNow(pilot)).resolves.toMatchObject({ company: null });
  });

  it("show the projects and open issues of a company", async () => {
    const { northstar, pilot, add, run } = await desk();
    await add("Placed", { assignment: within(pilot) });
    await add("Finished", { assignment: within(pilot), status: "done" });
    await add("Own", { companyId: northstar });
    await add("Plain");
    const [said] = await run(openCompany(northstar));
    expect(said).toContain(
      "**Northstar** · Customer\n\n- **Pilot** · Backlog · 1 of 2 issues\n- FOR-3 Own · To do · No priority\n- FOR-1 Placed · To do · No priority\n\n",
    );
  });

  it("ask with the customer on the card, and change nothing when it is another by then", async () => {
    const { workspaceId, northstar, halden, pilot, add, start, askFor, issueNow, cardOf } =
      await desk();
    await askFor("change_issue");
    const own = await add("Own", { companyId: halden });
    const asked = await start(changeIssue(own, { project: pilot }));
    const card = await cardOf(asked);
    expect(card.content).toMatchObject({
      fields: [
        { name: "Project", value: "No project → Pilot, No milestone" },
        { name: "Customer", value: "Halden Inc. → Northstar" },
      ],
    });
    await owner.ask(
      api.projects.change,
      { workspaceId, projectId: pilot },
      { property: "customer", from: northstar, to: null },
    );
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(issueNow(own)).resolves.toMatchObject({
      assignment: null,
      customer: { name: "Halden Inc." },
    });
  });

  it("take no customer off a project that shares the name of the one on the card", async () => {
    const { workspaceId, northstar, pilot, company, start, askFor, projectNow, cardOf } =
      await desk();
    await askFor("change_project");
    const asked = await start(changeProject(pilot, null));
    const card = await cardOf(asked);
    const namesake = await company("Northstar");
    await owner.ask(
      api.projects.change,
      { workspaceId, projectId: pilot },
      { property: "customer", from: northstar, to: namesake },
    );
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(projectNow(pilot)).resolves.toMatchObject({ company: { id: namesake } });
  });

  it("say on the card for Trash what stays, only where something does", async () => {
    const { northstar, halden, company, deal, add, start, cardOf } = await desk();
    const other = await company("Fernway");
    const parent = await add("Parent");
    await add("Below", { parent });
    const forAMonth = { name: "In Trash", value: "30 days. Anyone can restore it there." };
    const fieldsOf = async (call: Call) => (await cardOf(await start(call))).content;
    await expect(fieldsOf(trash("issue", String(parent)))).resolves.toEqual({
      kind: "fields",
      fields: [{ name: "Stays", value: "Its sub-issues" }, forAMonth],
    });
    await expect(fieldsOf(trash("company", northstar))).resolves.toEqual({
      kind: "fields",
      fields: [
        {
          name: "Stays",
          value: "Its projects and issues, without this customer until it is restored",
        },
        forAMonth,
      ],
    });
    const website = await deal("Website", halden);
    await expect(fieldsOf(trash("deal", website))).resolves.toEqual({
      kind: "fields",
      fields: [forAMonth],
    });
    await add("Call", { dealId: website });
    await expect(fieldsOf(trash("deal", website))).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Stays", value: "Its follow-ups, without this deal until it is restored" },
        forAMonth,
      ],
    });
    await expect(fieldsOf(trash("company", other))).resolves.toEqual({
      kind: "fields",
      fields: [forAMonth],
    });
  });
});
