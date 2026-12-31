import { randomUUID } from "node:crypto";
import { api, endpoints, todayIn } from "@company/shared";
import type {
  ActivityTarget,
  ChangeActivityInput,
  Company,
  Deal,
  LogActivityInput,
  LoggedKind,
  WrittenLine,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { found, join, outcome, person, problem, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;
let jay: Person;

beforeAll(async () => {
  [ana, sam, jay] = await Promise.all([person("Ana"), person("Sam"), person("Jay")]);
});

const missing = problem(404, "not_found");
const invalid = problem(400, "invalid");
const forbidden = problem(403, "forbidden");
const taken = problem(409, "already_created");
const named = ({ id }: Person) => `<person:${id}>`;

const newCompany = (name: string, ownerId: string | null = null) => ({
  id: randomUUID(),
  name,
  website: null,
  about: null,
  relationship: "prospect" as const,
  ownerId,
  labelIds: [],
});

/** Jay has made a company with a contact and a deal, so nobody else has to do with them. */
async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  await join(ana, workspaceId, jay);
  const at = { workspaceId };
  const { id: companyId } = await jay.ask(endpoints.createCompany, at, newCompany("Northstar"));
  const addContact = async (name: string) =>
    (
      await jay.ask(endpoints.createContact, at, {
        id: randomUUID(),
        name,
        role: null,
        company: { kind: "known", id: companyId },
        emails: [],
        phone: null,
        link: null,
        ownerId: null,
        doNotContact: false,
      })
    ).id;
  const { stages } = await jay.ask(endpoints.deals, at, null);
  const addDeal = async (name: string, ownerId: string | null = null) =>
    (
      await jay.ask(endpoints.createDeal, at, {
        id: randomUUID(),
        name,
        description: "",
        companyId,
        stageId: stages[0]?.id ?? "",
        ownerId,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
      })
    ).id;
  const company = { kind: "company", id: companyId } as const;
  const deal = { kind: "deal", id: await addDeal("Portal") } as const;
  return { workspaceId, company, deal, ren: await addContact("Ren"), addContact, addDeal };
}
type Team = Awaited<ReturnType<typeof team>>;

const send = (who: Person, { workspaceId }: Pick<Team, "workspaceId">, input: LogActivityInput) =>
  who.call(api.salesActivity.log, { workspaceId }, input);
const comment = (
  about: ActivityTarget,
  body: string,
  { id = randomUUID(), parentId = null }: { id?: string; parentId?: string | null } = {},
): LogActivityInput => ({ kind: "comment", id, about, parentId, body });
const logged = (
  about: ActivityTarget,
  day: string,
  {
    kind = "call",
    messageId = null,
    ...given
  }: {
    kind?: LoggedKind;
    messageId?: string | null;
    contactIds?: Array<string>;
    body?: string;
    id?: string;
  } = {},
): LogActivityInput => {
  const input = {
    id: randomUUID(),
    about,
    day,
    contactIds: [],
    body: "About the board.",
    ...given,
  };
  return kind === "email" ? { kind, messageId, ...input } : { kind, ...input };
};
async function write(who: Person, at: Team, input: LogActivityInput) {
  await who.ask(api.salesActivity.log, { workspaceId: at.workspaceId }, input);
  return input.id;
}
const change = (who: Person, at: Team, activityId: string, body: string) =>
  who.call(
    api.salesActivity.change,
    { workspaceId: at.workspaceId, activityId },
    { kind: "comment", body },
  );
const erase = (who: Person, at: Team, activityId: string) =>
  who.call(api.salesActivity.delete, { workspaceId: at.workspaceId, activityId }, null);

const readDeal = (who: Person, { workspaceId, deal }: Team) =>
  who.ask(endpoints.deal, { workspaceId, dealId: deal.id }, null);
const readCompany = (who: Person, { workspaceId, company }: Team) =>
  who.ask(endpoints.company, { workspaceId, companyId: company.id }, null);
const readContact = (who: Person, { workspaceId }: Team, contactId: string) =>
  who.ask(endpoints.contact, { workspaceId, contactId }, null);
const isWritten = (line: { kind: string }): line is WrittenLine =>
  line.kind === "comment" || line.kind === "logged";
const writtenOn = ({ activity }: Deal | Company) =>
  (activity as Array<{ kind: string }>).filter(isWritten);
const follow = (who: Person, { workspaceId }: Team, about: ActivityTarget, following: boolean) =>
  who.ask(api.salesActivity.follow, { workspaceId }, { about, following });
const see = (who: Person, { workspaceId }: Team, about: ActivityTarget, through: number) =>
  who.ask(api.salesActivity.markRead, { workspaceId }, { about, through });
/** What is new for someone, the oldest first in each company or deal, in few words. */
const newsFor = async (who: Person, { workspaceId }: Team) =>
  (await who.ask(endpoints.inbox, { workspaceId }, null)).sales.flatMap(({ about, items }) =>
    items
      .toReversed()
      .map((item) =>
        item.kind === "comment"
          ? `${item.by.name} ${item.isMention ? "mentioned" : "commented"} on ${about.name}: ${item.text}`
          : `${item.by.name} ${item.kind === "owner" ? "gave" : item.kind} ${about.name}`,
      ),
  );

describe("a comment", () => {
  it.each(["deal", "company"] as const)("stands on a %s with its replies", async (kind) => {
    const at = await team();
    const about = at[kind];
    const question = await write(ana, at, comment(about, `Did they answer, ${named(sam)}?`));
    await write(sam, at, comment(about, "Not yet.", { parentId: question }));
    const read = kind === "deal" ? readDeal : readCompany;
    expect(writtenOn(await read(jay, at))).toMatchObject([
      {
        kind: "comment",
        id: question,
        by: { name: "Ana" },
        mentions: [{ kind: "person", id: sam.id, name: "Sam" }],
        replies: [{ by: { name: "Sam" }, body: "Not yet." }],
      },
    ]);
  });

  it("is saved once when its request repeats, also after it was deleted", async () => {
    const at = await team();
    const input = comment(at.deal, "They like it.");
    const both = await Promise.all([send(ana, at, input), send(ana, at, input)]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    expect(writtenOn(await readDeal(ana, at))).toHaveLength(1);
    await expect(outcome(send(sam, at, input))).resolves.toEqual(taken);
    await erase(ana, at, input.id);
    expect((await send(ana, at, input)).status).toBe(200);
    expect(writtenOn(await readDeal(ana, at))).toEqual([]);
  });

  it("has one level of replies, about the same thing, and none to a call", async () => {
    const at = await team();
    const top = await write(ana, at, comment(at.deal, "Paid?"));
    const reply = await write(sam, at, comment(at.deal, "No.", { parentId: top }));
    const call = await write(sam, at, logged(at.deal, "2026-01-03"));
    const answer = (about: ActivityTarget, parentId: string) =>
      outcome(send(ana, at, comment(about, "When?", { parentId })));
    await expect(answer(at.deal, reply)).resolves.toEqual(invalid);
    await expect(answer(at.deal, call)).resolves.toEqual(invalid);
    await expect(answer(at.company, top)).resolves.toEqual(missing);
  });

  it("is only changed and deleted by its author, and stays empty above replies", async () => {
    const at = await team();
    const top = await write(ana, at, comment(at.deal, "Paid."));
    await write(sam, at, comment(at.deal, "No.", { parentId: top }));
    await expect(outcome(change(sam, at, top, "Not paid."))).resolves.toEqual(forbidden);
    await expect(outcome(erase(sam, at, top))).resolves.toEqual(forbidden);
    expect((await change(ana, at, top, "Paid.")).status).toBe(200);
    expect(writtenOn(await readDeal(sam, at))).toMatchObject([{ body: "Paid.", editedAt: null }]);
    expect((await change(ana, at, top, "Paid today.")).status).toBe(200);
    expect(writtenOn(await readDeal(sam, at))).toMatchObject([
      { body: "Paid today.", editedAt: expect.any(String) },
    ]);
    expect((await erase(ana, at, top)).status).toBe(200);
    expect(writtenOn(await readDeal(sam, at))).toMatchObject([
      { id: top, body: null, replies: [{ body: "No." }] },
    ]);
    await expect(outcome(change(ana, at, top, "Back"))).resolves.toEqual(missing);
  });

  it("names nobody who is not here", async () => {
    const at = await team();
    for (const mention of [`<person:${randomUUID()}>`, `<agent:${randomUUID()}>`]) {
      await expect(outcome(send(ana, at, comment(at.deal, mention)))).resolves.toEqual(invalid);
    }
  });

  it("finds nothing in Trash or in another workspace", async () => {
    const at = await team();
    const id = await write(jay, at, comment(at.deal, "Here."));
    const there = { ...at, workspaceId: await found(jay, "Juniper") };
    const tries = (place: Team) => [
      send(jay, place, comment(at.deal, "Too late.")),
      change(jay, place, id, "Changed"),
      erase(jay, place, id),
      jay.call(
        api.salesActivity.follow,
        { workspaceId: place.workspaceId },
        { about: at.deal, following: true },
      ),
      jay.call(
        api.salesActivity.markRead,
        { workspaceId: place.workspaceId },
        { about: at.deal, through: 1 },
      ),
    ];
    for (const answer of tries(there)) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
    await jay.ask(endpoints.trashDeal, { workspaceId: at.workspaceId, dealId: at.deal.id }, null);
    for (const answer of tries(at)) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
  });
});

describe("a call, meeting or email", () => {
  it("is the last contact of its deal, company and contacts, and a comment is not", async () => {
    const at = await team();
    await write(jay, at, logged(at.deal, "2026-01-03", { contactIds: [at.ren] }));
    await write(jay, at, comment(at.deal, "They sounded happy."));
    const call = { kind: "call", day: "2026-01-03" };
    expect((await readDeal(ana, at)).lastContact).toEqual(call);
    expect((await readCompany(ana, at)).lastContact).toEqual(call);
    expect((await readContact(ana, at, at.ren)).lastContact).toEqual(call);
    const place = { workspaceId: at.workspaceId };
    const [[company], [contact], { deals }] = await Promise.all([
      ana.ask(endpoints.companies, place, null),
      ana.ask(endpoints.contacts, place, null),
      ana.ask(endpoints.deals, place, null),
    ]);
    expect([company, contact, deals[0]].map((it) => it?.lastContact)).toEqual([call, call, call]);

    // An older one that someone writes down later changes nothing, and a newer one does.
    await write(jay, at, logged(at.company, "2025-12-20", { kind: "meeting" }));
    expect((await readCompany(ana, at)).lastContact).toEqual(call);
    const email = await write(jay, at, logged(at.company, "2026-01-04", { kind: "email" }));
    expect((await readCompany(ana, at)).lastContact).toEqual({ kind: "email", day: "2026-01-04" });
    expect((await readDeal(ana, at)).lastContact).toEqual(call);
    await erase(jay, at, email);
    expect((await readCompany(ana, at)).lastContact).toEqual(call);
    await jay.ask(endpoints.trashDeal, { ...place, dealId: at.deal.id }, null);
    expect((await readCompany(ana, at)).lastContact).toEqual({
      kind: "meeting",
      day: "2025-12-20",
    });
    expect((await readContact(ana, at, at.ren)).lastContact).toBeNull();
  });

  it("is changed by its author, with its day and who took part", async () => {
    const at = await team();
    const lea = await at.addContact("Lea");
    const id = await write(jay, at, logged(at.deal, "2026-01-03", { contactIds: [at.ren] }));
    const place = { workspaceId: at.workspaceId, activityId: id };
    const next: ChangeActivityInput = {
      kind: "logged",
      day: "2026-01-02",
      contactIds: [lea],
      body: "Prices.",
    };
    await expect(outcome(sam.call(api.salesActivity.change, place, next))).resolves.toEqual(
      forbidden,
    );
    await jay.ask(api.salesActivity.change, place, next);
    expect(writtenOn(await readDeal(ana, at))).toMatchObject([
      {
        what: "call",
        day: "2026-01-02",
        contacts: [{ id: lea, name: "Lea" }],
        body: "Prices.",
        editedAt: expect.any(String),
      },
    ]);
    await expect(outcome(change(jay, at, id, "Only words"))).resolves.toEqual(invalid);
  });

  it("lies behind, and names contacts who are there", async () => {
    const at = await team();
    const { timeZone } = await ana.ask(endpoints.workspace, { workspaceId: at.workspaceId }, null);
    const dayIn = (days: number) =>
      todayIn(timeZone, new Date(Date.now() + days * 24 * 60 * 60 * 1000));
    expect((await send(jay, at, logged(at.deal, dayIn(0)))).status).toBe(200);
    await expect(outcome(send(jay, at, logged(at.deal, dayIn(1))))).resolves.toEqual(invalid);
    const id = await write(jay, at, logged(at.deal, "2026-01-03", { contactIds: [at.ren] }));
    const place = { workspaceId: at.workspaceId };
    await jay.ask(endpoints.trashContact, { ...place, contactId: at.ren }, null);
    await expect(
      outcome(send(jay, at, logged(at.deal, "2026-01-03", { contactIds: [at.ren] }))),
    ).resolves.toEqual(invalid);
    // Whoever took part already can stay.
    await jay.ask(
      api.salesActivity.change,
      { ...place, activityId: id },
      { kind: "logged", day: "2026-01-03", contactIds: [at.ren], body: "Corrected." },
    );
    await jay.ask(endpoints.deleteContact, { ...place, contactId: at.ren }, null);
    expect(writtenOn(await readDeal(ana, at))).toMatchObject([
      { body: "Corrected.", contacts: [] },
      { contacts: [] },
    ]);
  });

  it("is there once for one Message-ID, also when two people log it at once", async () => {
    const at = await team();
    const email = (messageId: string, about: ActivityTarget = at.deal) =>
      logged(about, "2026-01-04", { kind: "email", messageId });
    const answers = await Promise.all([
      jay.ask(
        api.salesActivity.log,
        { workspaceId: at.workspaceId },
        email("<board@northstar.example>"),
      ),
      sam.ask(
        api.salesActivity.log,
        { workspaceId: at.workspaceId },
        email("board@northstar.example", at.company),
      ),
    ]);
    expect(answers[0]).toEqual(answers[1]);
    const written = [
      ...writtenOn(await readDeal(ana, at)),
      ...writtenOn(await readCompany(ana, at)),
    ];
    expect(written.map(({ id }) => id)).toEqual([answers[0].id]);

    // Whoever wrote it down in the wrong place deletes it and logs it again.
    const author = [jay, sam].find(({ id }) => id === written[0]?.authorId);
    await erase(author!, at, answers[0].id);
    const again = await ana.ask(
      api.salesActivity.log,
      { workspaceId: at.workspaceId },
      email("board@northstar.example"),
    );
    expect(again.id).not.toBe(answers[0].id);
    expect((await send(ana, at, email("other@northstar.example"))).status).toBe(200);
    expect(writtenOn(await readDeal(ana, at))).toHaveLength(2);
  });
});

describe("one activity", () => {
  it("has the deals and project updates of a company, each at its day", async () => {
    const at = await team();
    const place = { workspaceId: at.workspaceId };
    await write(jay, at, comment(at.company, "New customer."));
    await write(jay, at, comment(at.deal, "They like it."));
    await write(jay, at, logged(at.deal, "2026-01-03", { contactIds: [at.ren] }));
    const { id: projectId } = await jay.ask(endpoints.createProject, place, {
      id: randomUUID(),
      name: "Pilot",
      summary: null,
      leadId: null,
      status: "planned",
      startOn: null,
      targetOn: null,
      companyId: at.company.id,
    });
    await jay.ask(
      endpoints.postProjectUpdate,
      { ...place, projectId },
      { id: randomUUID(), health: "on_track", body: "Kickoff went well." },
    );
    const { activity } = await readCompany(ana, at);
    expect(
      activity.map((line) =>
        line.kind === "deal"
          ? `${line.deal.name}: ${line.line.kind}`
          : line.kind === "update"
            ? `${line.project.name}: ${line.body}`
            : line.kind,
      ),
    ).toEqual([
      // It took place long before anybody made the company here.
      "Portal: logged",
      "created",
      "Portal: created",
      "comment",
      "Portal: comment",
      "Pilot: Kickoff went well.",
    ]);
    expect((await readContact(ana, at, at.ren)).activity).toMatchObject([
      { kind: "logged", about: { kind: "deal", name: "Portal" } },
      { kind: "created" },
    ]);
    await jay.ask(endpoints.trashDeal, { ...place, dealId: at.deal.id }, null);
    expect((await readCompany(ana, at)).activity.map(({ kind }) => kind)).toEqual([
      "created",
      "comment",
      "update",
    ]);
  });
});

describe("news", () => {
  it("reaches whoever is mentioned, not whoever wrote it, until they saw it", async () => {
    const at = await team();
    await write(ana, at, comment(at.deal, `Can you call Ren, ${named(sam)}?`));
    const told = ["Ana mentioned on Portal: Can you call Ren, @Sam?"];
    await expect(newsFor(sam, at)).resolves.toEqual(told);
    await expect(newsFor(ana, at)).resolves.toEqual([]);
    await expect(newsFor(jay, at)).resolves.toEqual([
      "Ana commented on Portal: Can you call Ren, @Sam?",
    ]);
    await expect(readDeal(sam, at)).resolves.toMatchObject({ following: true, news: 1, seen: 0 });
    await see(sam, at, at.deal, 1);
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    await write(ana, at, comment(at.deal, "Thanks."));
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana commented on Portal: Thanks."]);
    await see(sam, at, at.deal, 1);
    await expect(newsFor(sam, at)).resolves.toHaveLength(1);
  });

  it("is a call only for whom it names", async () => {
    const at = await team();
    await write(ana, at, logged(at.deal, "2026-01-03", { body: `Send the plan, ${named(sam)}.` }));
    await expect(newsFor(sam, at)).resolves.toEqual([
      "Ana mentioned on Portal: Send the plan, @Sam.",
    ]);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
  });

  it.each(["deal", "company"] as const)("tells whoever becomes the owner of a %s", async (kind) => {
    const at = await team();
    const { workspaceId } = at;
    const input = { property: "owner", from: null, to: sam.id } as const;
    await (kind === "deal"
      ? ana.ask(endpoints.changeDeal, { workspaceId, dealId: at.deal.id }, input)
      : ana.ask(endpoints.changeCompany, { workspaceId, companyId: at.company.id }, input));
    const name = kind === "deal" ? "Portal" : "Northstar";
    await expect(newsFor(sam, at)).resolves.toEqual([`Ana gave ${name}`]);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
    await write(ana, at, comment(at[kind], "Good luck."));
    await expect(newsFor(sam, at)).resolves.toEqual([
      `Ana gave ${name}`,
      `Ana commented on ${name}: Good luck.`,
    ]);
  });

  it("tells the owner of a new deal and company, and nobody about their own", async () => {
    const at = await team();
    await at.addDeal("Website", sam.id);
    await at.addDeal("Audit", jay.id);
    await jay.ask(
      endpoints.createCompany,
      { workspaceId: at.workspaceId },
      newCompany("Halden", sam.id),
    );
    await expect(newsFor(sam, at)).resolves.toEqual(["Jay gave Halden", "Jay gave Website"]);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
  });

  it("stops with Following, except for a mention, and begins again without the past", async () => {
    const at = await team();
    await follow(jay, at, at.deal, false);
    await write(ana, at, comment(at.deal, "One"));
    await write(jay, at, comment(at.deal, "I only answer."));
    await write(ana, at, comment(at.deal, `Two, ${named(jay)}`));
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana mentioned on Portal: Two, @Jay"]);
    await expect(readDeal(jay, at)).resolves.toMatchObject({ following: false });
    await follow(jay, at, at.deal, true);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
    await write(ana, at, comment(at.deal, "Three"));
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented on Portal: Three"]);
  });

  it("is quiet when words change, and leaves with them and with Trash", async () => {
    const at = await team();
    const place = { workspaceId: at.workspaceId, dealId: at.deal.id };
    const id = await write(ana, at, comment(at.deal, "Payd."));
    await change(ana, at, id, `Paid, ${named(sam)}.`);
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented on Portal: Paid, @Sam."]);
    await jay.ask(endpoints.trashDeal, place, null);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
    await jay.ask(endpoints.restoreDeal, place, null);
    await expect(newsFor(jay, at)).resolves.toHaveLength(1);
    await erase(ana, at, id);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
  });

  it("ends for someone who leaves, and what they wrote keeps their name", async () => {
    const at = await team();
    await write(sam, at, comment(at.deal, "Here."));
    await ana.ask(endpoints.removeMember, { workspaceId: at.workspaceId, userId: sam.id }, null);
    expect(writtenOn(await readDeal(ana, at))).toMatchObject([{ by: { name: "Sam" } }]);
    await expect(
      unrestricted((tx) =>
        tx.salesFollower.count({ where: { workspaceId: at.workspaceId, userId: sam.id } }),
      ),
    ).resolves.toBe(0);
    await expect(
      outcome(send(ana, at, comment(at.deal, `Again, ${named(sam)}.`))),
    ).resolves.toEqual(invalid);
  });
});
