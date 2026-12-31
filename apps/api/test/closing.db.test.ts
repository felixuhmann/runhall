import { randomUUID } from "node:crypto";
import { api, dayAfter, deal as dealOutput, endpoints, sawOf, todayIn } from "@company/shared";
import type {
  ChangeDealInput,
  CloseDealInput,
  CreateDealInput,
  CreateIssueInput,
  Deal,
  Losing,
  Winning,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addIssue, addPage, found, join, outcome, person, problem } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

const today = todayIn("UTC", new Date());
const changed = problem(409, "changed_elsewhere");
const invalid = problem(400, "invalid");
const made = async (answer: Response) => dealOutput.parse(await answer.json());
const NO_PROJECT = { kind: "none" } as const;

/** Sam owns a deal of Northstar in Negotiation, and Halden Studio is another company. */
async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  const addCompany = async (name: string) => {
    const { id } = await ana.ask(
      endpoints.createCompany,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        website: null,
        about: null,
        relationship: "prospect",
        ownerId: null,
        labelIds: [],
      },
    );
    return { id, name };
  };
  const [northstar, halden] = [await addCompany("Northstar"), await addCompany("Halden Studio")];
  const { stages } = await ana.ask(endpoints.deals, { workspaceId }, null);
  const addDeal = (input: Partial<CreateDealInput> = {}) =>
    ana.ask(
      endpoints.createDeal,
      { workspaceId },
      {
        id: randomUUID(),
        name: "Customer portal",
        description: "They need it in spring.",
        companyId: northstar.id,
        stageId: stages.at(-1)!.id,
        ownerId: sam.id,
        once: 2_400_000,
        monthly: 180_000,
        closesOn: null,
        source: "referral",
        sentById: null,
        contactIds: [],
        labelIds: [],
        ...input,
      },
    );
  const deal = await addDeal();
  const at = (dealId = deal.id) => ({ workspaceId, dealId });
  const read = (dealId?: string, who = ana) => who.ask(endpoints.deal, at(dealId), null);
  const close = (who: Person, input: CloseDealInput, dealId?: string) =>
    who.call(endpoints.closeDeal, at(dealId), input);
  const change = (input: ChangeDealInput, dealId?: string) =>
    outcome(ana.call(endpoints.changeDeal, at(dealId), input));
  const addProject = async (name: string, companyId: string | null) => {
    const { id } = await ana.ask(
      endpoints.createProject,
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
  const followUp = (input: Partial<CreateIssueInput> = {}) =>
    addIssue(ana, workspaceId, { dealId: deal.id, status: "todo", ...input });
  const issue = ({ number }: { number: number }) =>
    ana.ask(api.issues.read, { workspaceId, number: String(number) }, null);
  const project = (projectId: string) =>
    ana.ask(endpoints.project, { workspaceId, projectId }, null);
  const news = async (who: Person) =>
    (await who.ask(endpoints.inbox, { workspaceId }, null)).sales.flatMap(({ items }) =>
      items.map(({ kind, by, ...item }) => [
        kind,
        by.name,
        ...("leads" in item && item.leads ? ["leads"] : []),
      ]),
    );
  return {
    workspaceId,
    northstar,
    halden,
    stages,
    deal,
    addDeal,
    read,
    close,
    change,
    addProject,
    followUp,
    issue,
    project,
    news,
  };
}

const won = (input: Partial<Winning> = {}): Winning => ({
  to: "won",
  id: randomUUID(),
  on: today,
  once: 2_400_000,
  monthly: 180_000,
  startsOn: today,
  endsOn: dayAfter(today, 364),
  project: NO_PROJECT,
  followUps: [],
  customerFrom: null,
  saw: { once: 2_400_000, monthly: 180_000, startsOn: null, endsOn: null, projectId: null },
  ...input,
});
const newProject = (input: object = {}) => ({
  kind: "new" as const,
  id: randomUUID(),
  name: "Northstar portal",
  leadId: ana.id,
  targetOn: null,
  withDescription: true,
  withLinks: true,
  ...input,
});
const lost = (input: Partial<Losing> = {}): Losing => ({
  to: "lost",
  id: randomUUID(),
  on: today,
  reason: "price",
  note: null,
  followUps: [],
  ...input,
});
const said = (activity: Deal["activity"]) =>
  activity.map(({ at: _, thread: _thread, by, ...line }) => ({ ...line, by: by.name }));

const take = (id: string, input: Partial<Winning> = {}) =>
  won({ project: { kind: "known", id, withLinks: true }, ...input });

describe("winning", () => {
  it("makes one project when two people win at once and one request is repeated", async () => {
    const { workspaceId, close, read } = await team();
    const byAna = won({ project: newProject() });
    const answers = await Promise.all([
      outcome(close(ana, byAna)),
      outcome(close(sam, won({ project: newProject({ leadId: sam.id }) }))),
      outcome(close(ana, byAna)),
    ]);
    const { projects } = await ana.ask(api.issues.list, { workspaceId }, { since: null });
    const { project, activity } = await read();
    expect(projects.map(({ id }) => id)).toEqual([project?.id]);
    const ends = activity.filter(({ kind }) => kind === "won");
    expect(ends).toHaveLength(1);
    // Either of the two can be first, and the other one hears that it is won.
    const refused = ends[0]?.by.name === "Ana" ? [answers[1]] : [answers[0], answers[2]];
    expect(answers.filter(([status]) => status !== 200)).toEqual(refused.map(() => changed));
  });

  it("gives the project what the deal had, and settles the follow-ups", async () => {
    const { workspaceId, northstar, deal, close, read, change, followUp, issue, project } =
      await team();
    const page = await addPage(ana, workspaceId, { title: "Offer" });
    for (const to of [
      { kind: "page", pageId: page.id } as const,
      { kind: "web", url: "https://northstar.example/brief", title: "Brief" } as const,
    ]) {
      await change({ property: "link", to });
    }
    const [call, order, visit] = [
      await followUp({ title: "Call Ren" }),
      await followUp({ title: "Order the servers" }),
      await followUp({ title: "Visit them" }),
    ];
    const byAna = won({
      project: newProject({ targetOn: "2027-06-30" }),
      followUps: [
        { number: call.number, then: "done" },
        { number: order.number, then: "move" },
      ],
      customerFrom: "prospect",
    });
    await close(ana, byAna);
    const now = await read();
    expect(now).toMatchObject({
      state: "won",
      closedOn: today,
      startsOn: today,
      stage: { name: "Negotiation" },
      project: { name: "Northstar portal" },
    });
    const made = await project(now.project!.id);
    expect(made).toMatchObject({
      name: "Northstar portal",
      status: "planned",
      company: northstar,
      lead: { userId: ana.id },
      startOn: today,
      targetOn: "2027-06-30",
      deals: [{ id: deal.id, name: "Customer portal", state: "won", monthly: 180_000 }],
    });
    expect(made.links.map(({ title }) => title)).toEqual(["Brief", "Offer"]);
    const home = await ana.ask(endpoints.page, { workspaceId, pageId: made.home!.id }, null);
    expect(home.body).toBe("They need it in spring.");
    await expect(issue(call)).resolves.toMatchObject({ status: "done", dealId: deal.id });
    await expect(issue(order)).resolves.toMatchObject({
      status: "todo",
      dealId: null,
      assignment: { projectId: made.id },
      customer: northstar,
    });
    await expect(issue(visit)).resolves.toMatchObject({ status: "todo", dealId: deal.id });
    await expect(
      ana.ask(endpoints.company, { workspaceId, companyId: northstar.id }, null),
    ).resolves.toMatchObject({ relationship: "customer" });
    expect(made.activity.map(({ kind }) => kind)).toEqual(["created", "deal"]);
  });

  it("takes a project of the same customer or of none, and no other", async () => {
    const { northstar, halden, deal, close, read, addProject, project } = await team();
    const [free, theirs] = [
      await addProject("Portal", null),
      await addProject("Website", halden.id),
    ];
    await expect(outcome(close(ana, take(theirs)))).resolves.toEqual([
      409,
      JSON.stringify({
        error: "two_customers",
        clash: {
          project: { name: "Website", customer: "Halden Studio" },
          deal: { name: "Customer portal", customer: "Northstar" },
        },
      }),
    ]);
    await expect(read()).resolves.toMatchObject({ state: "open", project: null });
    await close(ana, take(free));
    await expect(project(free)).resolves.toMatchObject({
      company: northstar,
      deals: [{ id: deal.id }],
    });
  });

  it("refuses what cannot be and then changes nothing", async () => {
    const { close, read, followUp } = await team();
    const { number } = await followUp();
    for (const input of [
      won({ on: dayAfter(today, 1) }),
      won({ startsOn: "2027-02-01", endsOn: "2027-01-31" }),
      won({ project: newProject({ leadId: randomUUID() }) }),
      won({ project: { kind: "known", id: randomUUID(), withLinks: true } }),
      won({ followUps: [{ number, then: "move" }] }),
      lost({ on: dayAfter(today, 1) }),
    ]) {
      const [status] = await outcome(close(ana, input));
      expect(status).toBe(400);
    }
    await expect(read()).resolves.toMatchObject({ state: "open" });
  });

  it("leaves out pages that whoever wins cannot open, and follow-ups that changed meanwhile", async () => {
    const { workspaceId, close, read, change, followUp, issue, project } = await team();
    const secret = await addPage(ana, workspaceId, { title: "Margins" });
    await ana.ask(
      endpoints.setPageAccess,
      { workspaceId, pageId: secret.id },
      {
        access: { kind: "selected", readerIds: [ana.id], roleIds: [] },
        base: { kind: "everyone" },
      },
    );
    await change({ property: "link", to: { kind: "page", pageId: secret.id } });
    const closed = await followUp({ status: "canceled" });
    await close(
      sam,
      won({ project: newProject(), followUps: [{ number: closed.number, then: "done" }] }),
    );
    const made = await project((await read()).project!.id);
    expect(made.links).toEqual([]);
    await expect(issue(closed)).resolves.toMatchObject({ status: "canceled" });
  });

  it("keeps in the activity what the deal was worth on that day", async () => {
    const { close, read, change } = await team();
    await close(ana, won({ once: 2_000_000 }));
    await change({ property: "once", from: 2_000_000, to: 1_000_000 });
    const lines = said((await read()).activity);
    expect(lines.slice(-3)).toEqual([
      { kind: "once", from: 2_400_000, to: 2_000_000, by: "Ana" },
      {
        kind: "won",
        on: today,
        once: 2_000_000,
        monthly: 180_000,
        startsOn: today,
        endsOn: dayAfter(today, 364),
        project: null,
        by: "Ana",
      },
      { kind: "once", from: 2_000_000, to: 1_000_000, by: "Ana" },
    ]);
  });
});

describe("winning what somebody else changed meanwhile", () => {
  it.each<[string, Extract<ChangeDealInput, { from: unknown; to: unknown }>]>([
    ["amount", { property: "once", from: 2_400_000, to: 1_500_000 }],
    ["monthly amount", { property: "monthly", from: 180_000, to: null }],
    ["start", { property: "startsOn", from: null, to: "2027-02-01" }],
    ["end", { property: "endsOn", from: null, to: "2030-01-31" }],
  ])("is refused with another %s, and goes through once that was seen", async (_, input) => {
    const { close, read, change } = await team();
    const { saw } = won();
    const byJay = won({ once: 1_000_000, monthly: 90_000 });
    await expect(change(input)).resolves.toMatchObject([200, expect.anything()]);
    await expect(outcome(close(sam, byJay))).resolves.toEqual(changed);
    const now = await read();
    expect(now).toMatchObject({ state: "open", [input.property]: input.to });
    expect((await close(sam, { ...byJay, saw: { ...saw, ...sawOf(now) } })).status).toBe(200);
    await expect(read()).resolves.toMatchObject({
      state: "won",
      once: 1_000_000,
      monthly: 90_000,
      startsOn: today,
    });
  });

  it("is refused with another project or relationship, but not with what it asks for", async () => {
    const { workspaceId, northstar, close, read, change, addProject } = await team();
    const [portal, shop] = [await addProject("Portal", null), await addProject("Shop", null)];
    await change({ property: "project", from: null, to: portal });
    for (const project of [
      NO_PROJECT,
      newProject(),
      { kind: "known", id: shop, withLinks: true } as const,
    ]) {
      await expect(outcome(close(sam, won({ project })))).resolves.toEqual(changed);
    }
    const { projects } = await ana.ask(api.issues.list, { workspaceId }, { since: null });
    expect(projects.map(({ name }) => name).toSorted()).toEqual(["Portal", "Shop"]);
    await ana.ask(
      endpoints.changeCompany,
      { workspaceId, companyId: northstar.id },
      { property: "relationship", from: "prospect", to: "partner" },
    );
    const sure = { ...take(portal), customerFrom: "prospect" } as const;
    await expect(outcome(close(sam, sure))).resolves.toEqual(changed);
    await expect(read()).resolves.toMatchObject({ state: "open", once: 2_400_000 });
    await change({ property: "once", from: 2_400_000, to: 2_000_000 });
    expect((await close(sam, take(portal, { once: 2_000_000 }))).status).toBe(200);
    await expect(read()).resolves.toMatchObject({ state: "won", project: { id: portal } });
  });
});

describe("losing and reopening", () => {
  it("cancels follow-ups, keeps the stage and comes back with it", async () => {
    const { stages, close, read, change, followUp, issue } = await team();
    const [call, visit] = [await followUp(), await followUp()];
    await close(
      ana,
      lost({ note: "They build it.", followUps: [{ number: call.number, then: "cancel" }] }),
    );
    await expect(read()).resolves.toMatchObject({
      state: "lost",
      closedOn: today,
      lostReason: "price",
      lostNote: "They build it.",
      stage: { name: "Negotiation" },
    });
    await expect(issue(call)).resolves.toMatchObject({ status: "canceled" });
    await expect(issue(visit)).resolves.toMatchObject({ status: "todo" });
    const [first, last] = [stages[0]!.id, stages.at(-1)!.id];
    await expect(change({ property: "stage", from: last, to: first })).resolves.toEqual(
      problem(409, "deal_closed"),
    );
    await expect(outcome(close(sam, won()))).resolves.toEqual(changed);
    const again = { to: "open", id: randomUUID() } as const;
    await close(ana, again);
    await close(ana, again);
    const now = await read();
    expect(now).toMatchObject({
      state: "open",
      closedOn: null,
      lostReason: null,
      lostNote: null,
      stage: { name: "Negotiation" },
    });
    expect(now.activity.filter(({ kind }) => kind === "reopened")).toHaveLength(1);
  });

  it("does not win a deal again when the old request arrives after it was reopened", async () => {
    const { close, read } = await team();
    const first = won();
    await close(ana, first);
    await close(sam, { to: "open", id: randomUUID() });
    await close(ana, first);
    await expect(read()).resolves.toMatchObject({ state: "open" });
  });

  it("keeps the project of a won deal", async () => {
    const { close, read } = await team();
    await close(ana, won({ project: newProject() }));
    const { project } = await read();
    await close(ana, { to: "open", id: randomUUID() });
    await expect(read()).resolves.toMatchObject({ state: "open", project });
  });

  it("keeps the owner who left until the deal opens again", async () => {
    const { workspaceId, addDeal, close, read } = await team();
    const open = await addDeal({ name: "Audit" });
    await close(ana, won());
    await ana.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    await expect(read()).resolves.toMatchObject({ owner: { userId: sam.id } });
    await expect(read(open.id)).resolves.toMatchObject({ owner: null });
    await close(ana, { to: "open", id: randomUUID() });
    const now = await read();
    expect(now.owner).toBeNull();
    expect(now.activity.map(({ kind }) => kind)).toContain("owner_left");
  });
});

describe("news", () => {
  it("tells followers of the end, and the lead of the new project also without following", async () => {
    const { workspaceId, deal, close, news } = await team();
    const kim = await person("Kim");
    await join(ana, workspaceId, kim);
    await sam.ask(
      api.salesActivity.markRead,
      { workspaceId },
      { about: { kind: "deal", id: deal.id }, through: 1 },
    );
    await close(ana, won({ project: newProject({ leadId: kim.id }) }));
    await expect(news(ana)).resolves.toEqual([]);
    await expect(news(sam)).resolves.toEqual([["won", "Ana"]]);
    await expect(news(kim)).resolves.toEqual([["won", "Ana", "leads"]]);
    await close(ana, { to: "open", id: randomUUID() });
    await expect(news(sam)).resolves.toEqual([["won", "Ana"]]);
    await close(ana, lost());
    await expect(news(kim)).resolves.toEqual([
      ["lost", "Ana"],
      ["won", "Ana", "leads"],
    ]);
  });
});

describe("a renewal", () => {
  it("is there once, with what the old deal had", async () => {
    const { workspaceId, northstar, deal, close, read, change } = await team();
    const people = [];
    for (const name of ["Ren Ito", "Kai Brandt"]) {
      const { id } = await ana.ask(
        endpoints.createContact,
        { workspaceId },
        {
          id: randomUUID(),
          name,
          role: null,
          company: { kind: "known", id: northstar.id },
          emails: [],
          phone: null,
          link: null,
          ownerId: null,
          doNotContact: false,
        },
      );
      await change({ property: "contact", contactId: id, isOn: true });
      people.push(id);
    }
    await change({ property: "mainContact", from: null, to: people[0]! });
    const renew = (who: Person) =>
      who.call(endpoints.startRenewal, { workspaceId, dealId: deal.id }, { id: randomUUID() });
    await expect(outcome(renew(ana))).resolves.toEqual(invalid);
    await close(ana, won({ endsOn: "2027-12-31", project: newProject() }));
    const both = await Promise.all([renew(ana), renew(sam)]);
    const [one, other] = await Promise.all(both.map(made));
    expect(one!.id).toBe(other!.id);
    const old = await read();
    expect(old.renewal).toEqual({
      id: one!.id,
      name: "Customer portal 2028",
      state: "open",
      stage: "Lead",
    });
    expect(one).toMatchObject({
      name: "Customer portal 2028",
      state: "open",
      company: northstar,
      stage: { name: "Lead" },
      owner: { userId: sam.id },
      once: 2_400_000,
      monthly: 180_000,
      startsOn: "2028-01-01",
      closesOn: "2027-12-31",
      source: "existing_customer",
      mainContact: { id: people[0] },
      renews: { id: deal.id },
      project: old.project,
    });
    expect(one!.contacts.map(({ name }) => name)).toEqual(["Kai Brandt", "Ren Ito"]);
    await ana.ask(endpoints.trashDeal, { workspaceId, dealId: one!.id }, null);
    await expect(read()).resolves.toMatchObject({ renewal: null });
    const next = await made(await renew(ana));
    expect(next.id).not.toBe(one!.id);
    await ana.ask(endpoints.restoreDeal, { workspaceId, dealId: one!.id }, null);
    await expect(read(one!.id)).resolves.toMatchObject({ renews: null });
  });
});

describe("the project and the days of a deal", () => {
  it("change by hand, within the same rules", async () => {
    const { northstar, halden, deal, change, addProject, project, read } = await team();
    const [free, theirs] = [
      await addProject("Portal", null),
      await addProject("Website", halden.id),
    ];
    const [status] = await change({ property: "project", from: null, to: theirs });
    expect(status).toBe(409);
    await change({ property: "project", from: null, to: free });
    const joined = await project(free);
    expect(joined).toMatchObject({ company: northstar, deals: [{ id: deal.id, state: "open" }] });
    const [clash] = await change({ property: "company", from: northstar.id, to: halden.id });
    expect(clash).toBe(409);
    await change({ property: "project", from: free, to: null });
    const left = await project(free);
    expect(left.deals).toEqual([]);
    expect(left.activity.slice(-2)).toMatchObject([
      { kind: "deal", added: true },
      { kind: "deal", added: false },
    ]);
    await change({ property: "startsOn", from: null, to: "2027-02-01" });
    await expect(change({ property: "endsOn", from: null, to: "2027-01-31" })).resolves.toEqual(
      invalid,
    );
    await change({ property: "willRenew", from: true, to: false });
    await expect(read()).resolves.toMatchObject({ startsOn: "2027-02-01", willRenew: false });
  });
});
