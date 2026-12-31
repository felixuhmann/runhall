import { randomUUID } from "node:crypto";
import { api, dayAfter, todayIn } from "@company/shared";
import type { ChangeDealInput, CloseDealInput, CreateDealInput, Winning } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, jay, onlyCard, owner, team, untilSaid } from "./cards.ts";
import { addIssue, addPage, read, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const close = (id: string, input: object): Call => ({
  name: "close_deal",
  input: { id, ...input },
});
const find = (input: object): Call => ({ name: "find_deals", input });
const renew = (id: string, input: object = {}): Call => ({
  name: "create_deal",
  input: { renews: id, ...input },
});

const today = todayIn("UTC", new Date());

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

/** Jay owns Customer portal of the prospect Northstar, with two open follow-ups. */
async function desk() {
  const { ask, setRule, agentId, workspaceId } = await team();
  const companyId = randomUUID();
  await owner.ask(
    api.companies.create,
    { workspaceId },
    {
      id: companyId,
      name: "Northstar",
      website: null,
      about: null,
      relationship: "prospect",
      ownerId: null,
      labelIds: [],
    },
  );
  const { stages } = await owner.ask(api.deals.list, { workspaceId }, null);
  const addDeal = (input: Partial<CreateDealInput> = {}) =>
    owner.ask(
      api.deals.create,
      { workspaceId },
      {
        id: randomUUID(),
        name: "Customer portal",
        description: "They need it in spring.",
        companyId,
        stageId: stages[0]!.id,
        ownerId: jay.id,
        once: 2_400_000,
        monthly: 180_000,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
        ...input,
      },
    );
  const deal = await addDeal();
  const followUp = (title: string) => addIssue(owner, workspaceId, { title, dealId: deal.id });
  await followUp("Ask Ren about the board");
  await followUp("Prepare the login workshop");
  const start = async (...tools: Array<Call>) => {
    const target = await ask(calls(...tools));
    await untilRun(owner, target, "complete");
    return target;
  };
  const dealNow = (dealId = deal.id) => owner.ask(api.deals.read, { workspaceId, dealId }, null);
  return {
    workspaceId,
    companyId,
    deal,
    addDeal,
    dealNow,
    start,
    allowClosing: () => setRule("on", "ask", agentId, "close_deal"),
    run: async (...tools: Array<Call>) => results(await start(...tools)),
    closeAsOwner: (input: CloseDealInput, dealId = deal.id) =>
      owner.ask(api.deals.close, { workspaceId, dealId }, input),
    contentOf: (requestId: string) =>
      jay.ask(api.requests.readContent, { workspaceId, requestId }, null),
  };
}

type ValueChange = Extract<ChangeDealInput, { property: "once" | "endsOn" }>;
const won = (input: Partial<Winning> = {}): Winning => ({
  to: "won",
  id: randomUUID(),
  on: today,
  once: null,
  monthly: 180_000,
  startsOn: null,
  endsOn: null,
  project: { kind: "none" },
  followUps: [],
  customerFrom: null,
  saw: { once: 2_400_000, monthly: 180_000, startsOn: null, endsOn: null, projectId: null },
  ...input,
});

describe.concurrent("an agent closes deals", () => {
  it("asks first with everything that will happen, and then does exactly that", async () => {
    const { workspaceId, companyId, deal, dealNow, start, contentOf } = await desk();
    const page = await addPage(owner, workspaceId, { title: "Proposal" });
    await owner.ask(
      api.deals.change,
      { workspaceId, dealId: deal.id },
      { property: "link", to: { kind: "page", pageId: page.id } },
    );
    const target = await start(
      close(deal.id, {
        to: "won",
        endsOn: "2028-01-31",
        startsOn: "2027-02-01",
        project: { name: "Northstar portal", lead: "Mira", target: "2027-04-30" },
        followUps: [
          { key: "FOR-1", then: "done" },
          { key: "for-2", then: "move" },
        ],
      }),
    );
    const card = await onlyCard(target);
    expect(card.title).toBe("Mark the deal “Customer portal” as won");
    await expect(contentOf(card.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Customer", value: "Northstar" },
        { name: "Result", value: `Won on ${today}` },
        { name: "Value", value: "€24,000 + €1,800 a month" },
        { name: "Runs", value: "from 2027-02-01 until 2028-01-31" },
        { name: "Project", value: "New: Northstar portal" },
        { name: "Lead", value: "Mira" },
        { name: "Target", value: "2027-04-30" },
        { name: "Home page", value: "A new page that begins with the description of the deal" },
        { name: "Pages and links", value: "Proposal" },
        { name: "FOR-2", value: "Prepare the login workshop: moves to the project" },
        { name: "FOR-1", value: "Ask Ren about the board: is done" },
        { name: "Relationship", value: "Prospect → Customer" },
      ],
    });
    await expect(dealNow()).resolves.toMatchObject({ state: "open", project: null });
    await allow(owner, target, card);
    await untilSaid(target, "Its project is");
    const now = await dealNow();
    expect(now).toMatchObject({ state: "won", closedOn: today, endsOn: "2028-01-31" });
    expect(now.activity.at(-1)).toMatchObject({ kind: "won", by: { name: "Research" } });
    const project = await owner.ask(
      api.projects.read,
      { workspaceId, projectId: now.project!.id },
      null,
    );
    expect(project).toMatchObject({
      name: "Northstar portal",
      lead: { userId: owner.id },
      company: { id: companyId },
      targetOn: "2027-04-30",
      deals: [{ id: deal.id, state: "won" }],
      links: [{ title: "Proposal" }],
    });
    const { issues } = await owner.ask(api.issues.list, { workspaceId }, { since: null });
    expect(issues.toSorted((one, other) => one.number - other.number)).toMatchObject([
      { status: "done", dealId: deal.id },
      { status: "todo", dealId: null, assignment: { projectId: project.id } },
    ]);
  });

  it.each<[string, object, ValueChange, string, string]>([
    [
      "amount",
      { once: 10_000 },
      { property: "once", from: 2_400_000, to: 1_500_000 },
      "Value",
      "€24,000 + €1,800 a month → €10,000 + €1,800 a month",
    ],
    [
      "end",
      { startsOn: null, endsOn: "2028-01-31" },
      { property: "endsOn", from: null, to: "2030-12-31" },
      "Runs",
      "until 2028-01-31",
    ],
  ])(
    "saves nothing when the %s changed while the card waited",
    async (_, input, change, name, value) => {
      const { workspaceId, deal, dealNow, start, contentOf } = await desk();
      const target = await start(close(deal.id, { to: "won", ...input }));
      const card = await onlyCard(target);
      await expect(contentOf(card.id)).resolves.toMatchObject({
        fields: expect.arrayContaining([{ name, value }]),
      });
      await owner.ask(api.deals.change, { workspaceId, dealId: deal.id }, change);
      await allow(owner, target, card);
      await untilRun(owner, target, "complete");
      await expect(dealNow()).resolves.toMatchObject({
        state: "open",
        [change.property]: change.to,
      });
    },
  );

  it("saves nothing when a project or relationship came while the card waited", async () => {
    const { workspaceId, companyId, deal, dealNow, start } = await desk();
    const win = { to: "won", project: { name: "New portal" }, makeCustomer: true };
    const target = await start(close(deal.id, win));
    const card = await onlyCard(target);
    const projectId = randomUUID();
    await owner.ask(
      api.projects.create,
      { workspaceId },
      {
        id: projectId,
        name: "Portal",
        summary: null,
        leadId: null,
        status: "backlog",
        startOn: null,
        targetOn: null,
        companyId,
      },
    );
    await owner.ask(
      api.deals.change,
      { workspaceId, dealId: deal.id },
      { property: "project", from: null, to: projectId },
    );
    await allow(owner, target, card);
    await untilRun(owner, target, "complete");
    await expect(dealNow()).resolves.toMatchObject({ state: "open", project: { id: projectId } });
    const next = await start(close(deal.id, win));
    const other = await onlyCard(next);
    await owner.ask(
      api.companies.change,
      { workspaceId, companyId },
      { property: "relationship", from: "prospect", to: "partner" },
    );
    await allow(owner, next, other);
    await untilRun(owner, next, "complete");
    await expect(dealNow()).resolves.toMatchObject({ state: "open" });
  });

  it("saves nothing when a person won the deal while the card waited", async () => {
    const { deal, dealNow, start, closeAsOwner } = await desk();
    const target = await start(close(deal.id, { to: "lost", reason: "price" }));
    const card = await onlyCard(target);
    await closeAsOwner(won());
    await allow(owner, target, card);
    await untilRun(owner, target, "complete");
    const now = await dealNow();
    expect(now).toMatchObject({ state: "won", lostReason: null });
    expect(now.activity.filter(({ kind }) => kind === "lost")).toEqual([]);
  });

  it("does it at once when it may, and says what is wrong before anything is saved", async () => {
    const { deal, dealNow, run, allowClosing } = await desk();
    await allowClosing();
    const id = deal.id;
    await expect(
      run(
        close(id, { to: "won", followUps: [{ key: "FOR-9", then: "done" }] }),
        close(id, { to: "won", followUps: [{ key: "FOR-1", then: "cancel" }] }),
        close(id, { to: "won", followUps: [{ key: "FOR-1", then: "move" }] }),
        close(id, { to: "won", on: dayAfter(today, 1) }),
        close(id, { to: "won", project: { lead: "Zoe" } }),
        close(id, { to: "won", project: { id: randomUUID() } }),
        close(id, { to: "open" }),
        close(id, {
          to: "lost",
          reason: "competitor",
          note: "They took Halden",
          followUps: [{ key: "FOR-1", then: "cancel" }],
        }),
        close(id, { to: "won" }),
        close(id, { to: "open" }),
        close(id, { to: "won", monthly: null }),
      ),
    ).resolves.toEqual([
      "“FOR-9” is no open follow-up of this deal. These are: FOR-2 and FOR-1. Nothing was saved.",
      "The follow-ups of a won deal are done, moved to the project or left. Nothing was saved.",
      expect.stringContaining("Without a project, no follow-up can move there."),
      "The day cannot be one to come. Nothing was saved.",
      "There is no member called “Zoe”. The members are Mira and Jay. Nothing was saved.",
      expect.stringContaining("There is no project"),
      "“Customer portal” is open already. Nothing was changed.",
      "Marked the deal “Customer portal” as lost: Chose someone else.",
      "“Customer portal” is lost. Reopen it first. Nothing was saved.",
      "Reopened the deal “Customer portal” in Lead.",
      "Marked the deal “Customer portal” as won.",
    ]);
    const now = await dealNow();
    expect(now).toMatchObject({ state: "won", once: 2_400_000, monthly: null, project: null });
    expect(now.activity.map(({ kind }) => kind).slice(-4)).toEqual([
      "lost",
      "reopened",
      "monthly",
      "won",
    ]);
  });

  it("finds won deals and starts one renewal of each", async () => {
    const { workspaceId, deal, addDeal, run, closeAsOwner } = await desk();
    const later = await addDeal({ name: "Hosting" });
    await closeAsOwner(won({ endsOn: dayAfter(today, 60) }));
    await closeAsOwner(won({ endsOn: dayAfter(today, 61) }), later.id);
    const [open, ended, due] = await run(
      find({}),
      find({ state: ["won"] }),
      find({ renewal: ["due"] }),
    );
    const [made, again, wrong, other] = await run(
      renew(deal.id, { monthly: 2000 }),
      renew(deal.id),
      renew(later.id, { customer: randomUUID() }),
      { name: "change_deal", input: { id: later.id, willRenew: false } },
    );
    expect(open).toBe("It found none.");
    expect(ended).toContain("**Customer portal** · Northstar · Won");
    expect(ended).toContain("**Hosting** · Northstar · Won");
    expect(due).toContain("**Customer portal**");
    expect(due).not.toContain("**Hosting**");
    expect(made).toContain("Created the deal “Customer portal");
    expect(again).toContain("renews “Customer portal” already");
    expect(wrong).toContain("Nothing was saved.");
    expect(other).toContain("Changed the deal “Hosting”");
    const { deals } = await owner.ask(api.deals.list, { workspaceId }, null);
    expect(deals.filter(({ renews }) => renews !== null)).toMatchObject([
      { renews: { id: deal.id }, state: "open", monthly: 200_000, source: "existing_customer" },
    ]);
    expect(deals.find(({ id }) => id === later.id)).toMatchObject({ willRenew: false });
  });
});
