import { randomUUID } from "node:crypto";
import { api, endpoints, todayIn } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, jay, onlyCard, owner, team } from "./cards.ts";
import { read, untilRun } from "./harness.ts";
import type { Person, Target } from "./harness.ts";

const log = (kind: string, input: object) => ({ name: "log_activity", input: { kind, ...input } });
const readDeal = (id: string, input: object = {}) => ({
  name: "read_deal",
  input: { id, ...input },
});
const readCustomer = (kind: string, id: string) => ({ name: "read_customer", input: { kind, id } });

async function results(target: Target, who: Person) {
  const { events } = await read(who, target);
  const all = await Promise.all(
    events
      .filter(({ kind }) => kind === "step" || kind === "result")
      .map(({ position }) =>
        who.ask(api.conversations.readStepResults, { ...target, position: String(position) }, null),
      ),
  );
  return all.flatMap((it) => it.results);
}

/** A team with the company Northstar, its contact Ren and one deal. */
async function desk() {
  const { ask, ...rest } = await team();
  const { workspaceId } = rest;
  const [companyId, contactId, dealId] = [randomUUID(), randomUUID(), randomUUID()];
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
  await owner.ask(
    api.contacts.create,
    { workspaceId },
    {
      id: contactId,
      name: "Ren Ito",
      role: null,
      company: { kind: "known", id: companyId },
      emails: [],
      phone: null,
      link: null,
      ownerId: null,
      doNotContact: true,
    },
  );
  const { stages } = await owner.ask(api.deals.list, { workspaceId }, null);
  await owner.ask(
    api.deals.create,
    { workspaceId },
    {
      id: dealId,
      name: "Customer portal",
      description: "",
      companyId,
      stageId: stages[0]?.id ?? "",
      ownerId: null,
      once: null,
      monthly: null,
      closesOn: null,
      source: null,
      sentById: null,
      contactIds: [contactId],
      labelIds: [],
    },
  );
  const start = async (
    tools: Array<{ name: string; input: object }>,
    agent = rest.agentId,
    who = owner,
  ) => {
    const target = await ask(calls(...tools), agent, who, who === owner);
    await untilRun(who, target, "complete");
    return target;
  };
  const run = async (
    tools: Array<{ name: string; input: object }>,
    agent = rest.agentId,
    who = owner,
  ) => results(await start(tools, agent, who), who);
  const dealNow = () => owner.ask(api.deals.read, { workspaceId, dealId }, null);
  const logged = async () =>
    (await dealNow()).activity.flatMap((line) => (line.kind === "logged" ? [line] : []));
  return { ...rest, companyId, contactId, dealId, start, run, dealNow, logged };
}

const notes = (text: string | undefined) =>
  [...(text ?? "").matchAll(/Note (\d+)\./gu)].map(([, at]) => Number(at));

describe.concurrent("the tool for activity", () => {
  it("writes down a call and reads it on the deal, its company and its contact", async () => {
    const { workspaceId, agentId, companyId, contactId, dealId, run, dealNow, logged } =
      await desk();
    const call = { on: "deal", id: dealId, day: "2026-12-03", contacts: [contactId] };
    await expect(run([log("call", { ...call, text: "Asks for a pilot." })])).resolves.toEqual([
      "Logged a call with Ren Ito of 2026-12-03 on the deal “Customer portal”.",
    ]);
    await expect(logged()).resolves.toMatchObject([
      {
        by: { name: "Research" },
        thread: { agentId },
        what: "call",
        day: "2026-12-03",
        contacts: [{ id: contactId, name: "Ren Ito" }],
        body: "Asks for a pilot.",
      },
    ]);
    await expect(dealNow()).resolves.toMatchObject({
      lastContact: { kind: "call", day: "2026-12-03" },
    });
    const [deal, company, contact] = await run([
      readDeal(dealId),
      readCustomer("company", companyId),
      readCustomer("contact", contactId),
    ]);
    const line = "Call with Ren Ito: Asks for a pilot.";
    expect(deal).toContain(`2026-12-03 Research: ${line}`);
    expect(company).toContain(`2026-12-03 Research: Customer portal: ${line}`);
    expect(contact).toContain(`2026-12-03 Research: Customer portal: ${line}`);
    expect(contact).toContain("Do not contact");
    await expect(
      owner.ask(api.companies.read, { workspaceId, companyId }, null),
    ).resolves.toMatchObject({ lastContact: { kind: "call", day: "2026-12-03" } });
  });

  it("logs one email once, although two agents have it in two mailboxes", async () => {
    const { create, dealId, companyId, run, logged } = await desk();
    const scout = await create("Scout", { kind: "private" }, jay);
    const email = {
      on: "deal",
      id: dealId,
      day: "2026-12-04",
      text: "Asks for the first milestone.",
    };
    const [first, second] = await Promise.all([
      run([log("email", { ...email, messageId: "<one@northstar.example>" })]),
      run([log("email", { ...email, messageId: "one@northstar.example" })], scout, jay),
    ]);
    const [entry, ...others] = await logged();
    expect(others).toEqual([]);
    expect([...first, ...second].toSorted()).toEqual([
      "Logged an email of 2026-12-04 on the deal “Customer portal”.",
      `This email is there already: ${entry?.id}, on the deal “Customer portal” (${dealId}). Nothing was added.`,
    ]);
    await expect(
      run([
        log("email", {
          ...email,
          on: "company",
          id: companyId,
          messageId: "one@northstar.example",
        }),
      ]),
    ).resolves.toEqual([expect.stringContaining("This email is there already")]);
    await expect(logged()).resolves.toHaveLength(1);
  });

  it("comments, answers and mentions someone, who gets it in the inbox", async () => {
    const { workspaceId, dealId, run, dealNow } = await desk();
    const on = { on: "deal", id: dealId };
    await run([log("comment", { ...on, text: "Who calls Ren?" })]);
    const first = (await dealNow()).activity.find((line) => line.kind === "comment");
    await expect(
      run([log("comment", { ...on, text: "@Jay, can you?", replyTo: first?.id })]),
    ).resolves.toEqual(["Commented on the deal “Customer portal” and mentioned Jay."]);
    await expect(dealNow()).resolves.toMatchObject({
      lastContact: null,
      activity: expect.arrayContaining([
        expect.objectContaining({
          kind: "comment",
          replies: [expect.objectContaining({ body: `<person:${jay.id}>, can you?` })],
        }),
      ]),
    });
    await expect(jay.ask(endpoints.inbox, { workspaceId }, null)).resolves.toMatchObject({
      sales: [
        {
          about: { kind: "deal", id: dealId },
          items: [{ kind: "comment", by: { name: "Research" }, isMention: true }],
        },
      ],
    });
    const [shown] = await run([readDeal(dealId)]);
    expect(shown).toContain("Research: Comment: @Jay, can you?");
  });

  it("says why it saved nothing", async () => {
    const { workspaceId, dealId, contactId, run, logged } = await desk();
    const on = { on: "deal", id: dealId, text: "Hello" };
    const tomorrow = todayIn("Pacific/Kiritimati", new Date(Date.now() + 86_400_000));
    const nobody = randomUUID();
    const nothing = " Nothing was saved.";
    await expect(
      run([
        log("call", on),
        log("call", { ...on, day: tomorrow }),
        log("call", { ...on, day: "3 January" }),
        log("call", { ...on, day: "2026-12-03", messageId: "one" }),
        log("call", { ...on, day: "2026-12-03", contacts: [nobody] }),
        log("call", { ...on, day: "2026-12-03", replyTo: nobody }),
        log("comment", { ...on, contacts: [contactId] }),
        log("comment", { ...on, replyTo: nobody }),
        log("comment", { ...on, text: `<person:${nobody}>` }),
        log("comment", { ...on, on: "company" }),
      ]),
    ).resolves.toEqual([
      `Give the day on which it took place, such as 2027-01-05.${nothing}`,
      `This day is still to come. Log it once it took place, and make an issue for what is planned.${nothing}`,
      expect.stringContaining(nothing),
      `Only an email has a messageId.${nothing}`,
      expect.stringContaining(`There is no contact with the ID “${nobody}”.`),
      `Only a comment can answer one.${nothing}`,
      `A comment has no day, contacts or messageId. Use call, meeting or email for what took place.${nothing}`,
      `The comment in replyTo is not there. Read the deal again.${nothing}`,
      `Name people with @ and their name, not with an ID.${nothing}`,
      expect.stringContaining(`There is no company with the ID “${dealId}”.`),
    ]);
    await expect(logged()).resolves.toEqual([]);
    await expect(jay.ask(endpoints.inbox, { workspaceId }, null)).resolves.toMatchObject({
      sales: [],
    });
  });

  it("waits for a person where the rule is to ask, who sees what it will write", async () => {
    const { workspaceId, agentId, dealId, contactId, setRule, start, logged } = await desk();
    await setRule("ask", "on", agentId, "log_activity");
    const target = await start([
      log("meeting", {
        on: "deal",
        id: dealId,
        day: "2026-12-05",
        contacts: [contactId],
        text: "Went over the plan.",
      }),
    ]);
    const card = await onlyCard(target);
    expect(card.title).toBe("Log a meeting on the deal “Customer portal”");
    await expect(
      owner.ask(api.requests.readContent, { workspaceId, requestId: card.id }, null),
    ).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Day", value: "2026-12-05" },
        { name: "Contacts", value: "Ren Ito" },
        { name: "Meeting", value: "Went over the plan." },
      ],
    });
    await expect(logged()).resolves.toEqual([]);
    await allow(owner, target, card);
    await untilRun(owner, target, "complete");
    await expect(logged()).resolves.toMatchObject([{ what: "meeting", day: "2026-12-05" }]);
  });

  it("reads much activity in parts, the newest first", async () => {
    const { workspaceId, dealId, run } = await desk();
    for (let at = 1; at <= 32; at += 1) {
      await owner.ask(
        api.salesActivity.log,
        { workspaceId },
        {
          kind: "comment",
          id: randomUUID(),
          about: { kind: "deal", id: dealId },
          parentId: null,
          body: `Note ${at}.`,
        },
      );
    }
    const [newest, older] = await run([readDeal(dealId), readDeal(dealId, { olderActivity: 3 })]);
    expect(notes(newest)).toEqual(Array.from({ length: 30 }, (_, at) => 32 - at));
    expect(notes(older)).toEqual([2, 1]);
  });
});
