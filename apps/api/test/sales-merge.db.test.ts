import { randomUUID } from "node:crypto";
import { endpoints, noDealFilter } from "@company/shared";
import type {
  ActivityTarget,
  ChangeCompanyInput,
  ChangeContactInput,
  CreateCompanyInput,
  CreateContactInput,
  CreateDealInput,
  CustomerKind,
  LogActivityInput,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  addIssue,
  addPage,
  found,
  join,
  newView,
  outcome,
  person,
  pickModel,
  problem,
  unrestricted,
  untilRun,
  viewOf,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  await work();
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  const { stages } = await ana.ask(endpoints.deals, { workspaceId }, null);
  const addCompany = async (name: string, input: Partial<CreateCompanyInput> = {}) => {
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
        ...input,
      },
    );
    return id;
  };
  const addContact = async (name: string, input: Partial<CreateContactInput> = {}) => {
    const { id } = await ana.ask(
      endpoints.createContact,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        role: null,
        company: { kind: "none" },
        emails: [],
        phone: null,
        link: null,
        ownerId: null,
        doNotContact: false,
        ...input,
      },
    );
    return id;
  };
  const addDeal = async (name: string, companyId: string, input: Partial<CreateDealInput> = {}) => {
    const { id } = await ana.ask(
      endpoints.createDeal,
      { workspaceId },
      {
        id: randomUUID(),
        name,
        companyId,
        description: "",
        stageId: stages[0]?.id ?? "",
        ownerId: null,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
        ...input,
      },
    );
    return id;
  };
  const addProject = async (name: string, companyId: string) => {
    const values = { summary: null, leadId: null, startOn: null, targetOn: null };
    const { id } = await ana.ask(
      endpoints.createProject,
      { workspaceId },
      { id: randomUUID(), name, status: "backlog", companyId, ...values },
    );
    return id;
  };
  const say = (who: Person, about: ActivityTarget, body: string, contactIds?: Array<string>) => {
    const input: LogActivityInput = contactIds
      ? { kind: "call", id: randomUUID(), about, body, day: "2026-12-01", contactIds }
      : { kind: "comment", id: randomUUID(), about, body, parentId: null };
    return who.ask(endpoints.logActivity, { workspaceId }, input);
  };
  const addField = async (kind: CustomerKind, name: string) => {
    const id = randomUUID();
    await ana.ask(
      endpoints.changeSalesSettings,
      { workspaceId },
      { change: "addField", kind, id, name, type: "text", choices: [] },
    );
    return id;
  };
  const company = (companyId: string, who = ana) =>
    who.ask(endpoints.company, { workspaceId, companyId }, null);
  const contact = (contactId: string, who = ana) =>
    who.ask(endpoints.contact, { workspaceId, contactId }, null);
  const changeCompany = (companyId: string, input: ChangeCompanyInput) =>
    ana.ask(endpoints.changeCompany, { workspaceId, companyId }, input);
  const changeContact = (contactId: string, input: ChangeContactInput) =>
    ana.ask(endpoints.changeContact, { workspaceId, contactId }, input);
  const mergeCompanies = async (companyId: string, otherId: string, take: Array<string> = []) => {
    const target = { workspaceId, companyId, otherId };
    const { state } = await ana.ask(endpoints.previewCompanyMerge, target, null);
    return ana.ask(endpoints.mergeCompanies, target, { take, state });
  };
  const mergeContacts = async (contactId: string, otherId: string, take: Array<string> = []) => {
    const target = { workspaceId, contactId, otherId };
    const { state } = await ana.ask(endpoints.previewContactMerge, target, null);
    return ana.ask(endpoints.mergeContacts, target, { take, state });
  };
  /** A comment that names it gives it a thread. */
  const addAgent = async (name: string) => {
    const agentId = randomUUID();
    await ana.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name,
        access: { kind: "public", reads: [], edits: [] },
        skillIds: [],
        face: "🦊",
        instructions: "Help.",
        model: await pickModel(ana, workspaceId, "works"),
      },
    );
    return agentId;
  };
  /** Names the agent on a company and waits until it has answered. */
  const callAgent = async (who: Person, agentId: string, companyId: string, words: string) => {
    await say(who, { kind: "company", id: companyId }, `<agent:${agentId}> ${words}`);
    const { threads } = await company(companyId, who);
    const conversationId = threads.find(({ agent }) => agent.id === agentId)?.id ?? "";
    await untilRun(who, { workspaceId, conversationId }, "complete");
    return conversationId;
  };
  const bringIn = async (kind: CustomerKind, content: string) => {
    const { id: fileId } = await ana.upload(workspaceId, "Clients.csv", content);
    const input = { kind, fileId, stages: {} };
    const seen = await ana.ask(
      endpoints.previewImport,
      { workspaceId },
      { ...input, columns: null },
    );
    return ana.ask(
      endpoints.importSales,
      { workspaceId },
      { ...input, id: randomUUID(), columns: seen.columns.map(({ to }) => to) },
    );
  };
  return {
    workspaceId,
    addCompany,
    addContact,
    addDeal,
    addProject,
    addField,
    addAgent,
    callAgent,
    say,
    company,
    contact,
    changeCompany,
    changeContact,
    mergeCompanies,
    mergeContacts,
    bringIn,
  };
}
const at = (id: string) => ({ kind: "known", id }) as const;
const names = (rows: Array<{ name: string }>) => rows.map(({ name }) => name);

/** How many rows of each table lead to this company or contact, by table and column. */
const rowsWith = (kind: CustomerKind, id: string) =>
  unrestricted(async (tx) => {
    const columns = await tx.$queryRaw<Array<{ table: string; column: string }>>`
      SELECT c.conrelid::regclass::text AS "table", a.attname::text AS "column" FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[array_position(
        c.confkey, (SELECT i.attnum FROM pg_attribute i WHERE i.attrelid = c.confrelid AND i.attname = 'id')
      )]
      WHERE c.contype = 'f' AND c.confrelid = ${`public.${kind}`}::regclass ORDER BY 1, 2`;
    const counts = new Map<string, number>();
    for (const { table, column } of columns) {
      const [row] = await tx.$queryRawUnsafe<[{ count: number }]>(
        `SELECT count(*)::int AS count FROM ${table} WHERE "${column}" = $1::uuid`,
        id,
      );
      counts.set(`${table}.${column}`, row.count);
    }
    return counts;
  });

describe.concurrent("two companies that become one", () => {
  it("keep everything that leads to either of them", async () => {
    const all = await team();
    const { workspaceId } = all;
    const cleo = await all.addAgent("Cleo");
    const [own, more] = [
      await all.addField("company", "Billing"),
      await all.addField("company", "Notes"),
    ];
    const label = await ana.ask(
      endpoints.createLabel,
      { workspaceId },
      { id: randomUUID(), name: "Trade fair" },
    );
    const [stays, other] = [
      await all.addCompany("Kestrel Health"),
      await all.addCompany("Kestrel"),
    ];
    await all.mergeCompanies(other, await all.addCompany("Kestrel Ltd"));
    const contactId = await all.addContact("Ren", { company: at(other) });
    await all.addDeal("Portal", other);
    await all.addDeal("Pilot", stays);
    await all.addProject("Relaunch", other);
    await all.addProject("Website", stays);
    await addIssue(ana, workspaceId, { title: "Send the invoice", companyId: other });
    await addIssue(ana, workspaceId, { title: "Call them", companyId: stays });
    const page = await addPage(ana, workspaceId);
    for (const input of [
      { property: "label", labelId: label.id, isOn: true },
      { property: "link", to: { kind: "page", pageId: page.id } },
      { property: "mainContact", from: null, to: contactId },
      { property: "field", fieldId: more, from: null, to: "Pays late" },
    ] satisfies Array<ChangeCompanyInput>) {
      await all.changeCompany(other, input);
    }
    await all.changeCompany(stays, {
      property: "field",
      fieldId: own,
      from: null,
      to: "By invoice",
    });
    await all.callAgent(sam, cleo, other, "look into the hovercraft");
    await all.bringIn("company", "Name,About\nKestrel,Hospitals");

    const before = [await rowsWith("company", stays), await rowsWith("company", other)] as const;
    // A table that is not here would be forgotten by the merge.
    expect([...before[1]].filter(([, count]) => count === 0)).toEqual([]);
    const merged = await all.mergeCompanies(stays, other);
    const after = await rowsWith("company", stays);
    expect(Object.fromEntries(after)).toEqual({
      ...Object.fromEntries(
        [...after.keys()].map((key) => [
          key,
          (before[0].get(key) ?? 0) + (before[1].get(key) ?? 0),
        ]),
      ),
      // Ana followed both already, and the other one is a former one now.
      "sales_follower.company_id": 2,
      "former_customer.company_id": 2,
      "work_event.company_id":
        (before[0].get("work_event.company_id") ?? 0) +
        (before[1].get("work_event.company_id") ?? 0) +
        1,
      // The other one is no longer to be found itself, only what was written about it.
      "passage.company_id": (before[0].get("passage.company_id") ?? 0) + 1,
    });
    expect([...(await rowsWith("company", other)).values()].every((count) => count === 0)).toBe(
      true,
    );

    expect(merged).toMatchObject({
      id: stays,
      name: "Kestrel Health",
      about: "Hospitals",
      dealCount: 2,
      labels: [{ name: "Trade fair" }],
      mainContact: { id: contactId },
      fields: { [own]: "By invoice", [more]: "Pays late" },
      links: [{ kind: "page", pageId: page.id }],
      threads: [{ agent: { name: "Cleo" } }],
    });
    expect(merged.activity.at(-1)).toMatchObject({ kind: "merged", name: "Kestrel" });
    const projects = await sam.ask(endpoints.projects, { workspaceId }, null);
    expect(projects.map(({ company }) => company?.id)).toEqual([stays, stays]);
    const { issues } = await sam.ask(endpoints.issues, { workspaceId }, { since: null });
    expect(issues.map(({ companyId }) => companyId)).toEqual([stays, stays]);
    await expect(
      sam.ask(endpoints.search, { workspaceId }, { query: "hovercraft" }),
    ).resolves.toMatchObject({ companies: [{ id: stays }] });
  });

  it("takes what someone chose, and what is empty", async () => {
    const all = await team();
    const field = await all.addField("company", "Billing");
    const stays = await all.addCompany("Kestrel", { website: "https://kestrel.example" });
    const other = await all.addCompany("Kestrel Health GmbH", {
      website: "https://kestrel-health.example",
      about: "Hospitals",
      relationship: "customer",
      ownerId: sam.id,
    });
    for (const [id, to] of [
      [stays, "By invoice"],
      [other, "By card"],
    ] as const) {
      await all.changeCompany(id, { property: "field", fieldId: field, from: null, to });
    }
    const target = { workspaceId: all.workspaceId, companyId: stays, otherId: other };
    const seen = await sam.ask(endpoints.previewCompanyMerge, target, null);
    expect(seen).toMatchObject({
      stays: { id: stays, name: "Kestrel" },
      other: { id: other, name: "Kestrel Health GmbH" },
      properties: [
        { key: "name", label: "Name", stays: "Kestrel", other: "Kestrel Health GmbH" },
        {
          key: "website",
          stays: "https://kestrel.example/",
          other: "https://kestrel-health.example/",
        },
        { key: "about", stays: null, other: "Hospitals" },
        { key: "relationship", stays: "Prospect", other: "Customer" },
        { key: "owner", stays: null, other: "Sam" },
        { label: "Billing", stays: "By invoice", other: "By card" },
      ],
    });
    const merge = (take: Array<string>, state = seen.state) =>
      sam.call(endpoints.mergeCompanies, target, { take, state });
    for (const take of [["about"], ["mainContact"], ["else"]]) {
      await expect(outcome(merge(take))).resolves.toEqual(problem(400, "invalid"));
    }
    const take = ["name", "website", "relationship", `field:${field}`];
    await all.changeCompany(stays, { property: "about", from: null, to: "Clinics" });
    await expect(outcome(merge(take))).resolves.toEqual(problem(409, "changed_elsewhere"));
    await all.changeCompany(stays, { property: "about", from: "Clinics", to: null });
    expect((await merge(take)).status).toBe(200);
    await expect(all.company(stays)).resolves.toMatchObject({
      name: "Kestrel Health GmbH",
      website: "https://kestrel-health.example/",
      domain: "kestrel-health.example",
      about: "Hospitals",
      relationship: "customer",
      owner: { userId: sam.id },
      fields: { [field]: "By card" },
    });
    // The name that is gone is the one to say.
    const { activity } = await all.company(stays);
    expect(activity.at(-1)).toMatchObject({ kind: "merged", name: "Kestrel", by: { name: "Sam" } });
  });

  it("happens once, and the old one leads to the one that stays", async () => {
    const all = await team();
    const { workspaceId } = all;
    const [stays, other, last] = [
      await all.addCompany("Kestrel", { website: "https://kestrel.example" }),
      await all.addCompany("Falcon", { website: "https://falcon.example" }),
      await all.addCompany("Osprey", { website: "https://osprey.example" }),
    ];
    const target = { workspaceId, companyId: stays, otherId: other };
    const { state } = await ana.ask(endpoints.previewCompanyMerge, target, null);
    const send = () => ana.ask(endpoints.mergeCompanies, target, { take: [], state });
    const done = await send();
    await expect(send()).resolves.toEqual(done);
    await expect(all.company(other, sam)).resolves.toMatchObject({ id: stays, name: "Kestrel" });
    // Also through a second merge, and to its own domain as well as to the first one.
    await all.mergeCompanies(last, stays);
    for (const id of [stays, other]) {
      await expect(all.company(id)).resolves.toMatchObject({ id: last, name: "Osprey" });
    }
    for (const [name, email] of [
      ["Ren", "ren@falcon.example"],
      ["Tom", "tom@kestrel.example"],
    ] as const) {
      const company = { kind: "new", id: randomUUID(), name: "Another" } as const;
      const id = await all.addContact(name, { emails: [email], company });
      await expect(all.contact(id)).resolves.toMatchObject({ company: { id: last } });
    }
    await all.bringIn("company", "Name,Website,About\nFalcon Inc,falcon.example,Birds");
    const companies = await ana.ask(endpoints.companies, { workspaceId }, null);
    expect(companies).toMatchObject([{ id: last, name: "Osprey", about: "Birds" }]);
    // Making the merged one once more is the same request as the one that made it.
    await all.addCompany("Falcon", { id: other });
    expect(await ana.ask(endpoints.companies, { workspaceId }, null)).toHaveLength(1);
    // A list that is out of date puts nothing else in Trash.
    await expect(
      outcome(ana.call(endpoints.trashCompany, { workspaceId, companyId: other }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("keeps a domain that a company took back after a merge", async () => {
    const all = await team();
    const { workspaceId } = all;
    const [stays, other, last] = [
      await all.addCompany("Kestrel", { website: "https://kestrel.example" }),
      await all.addCompany("Falcon", { website: "https://falcon.example" }),
      await all.addCompany("Osprey", { website: "https://osprey.example" }),
    ];
    await all.mergeCompanies(stays, other);
    await ana.ask(
      endpoints.changeCompany,
      { workspaceId, companyId: stays },
      { property: "website", from: "https://kestrel.example", to: "https://falcon.example" },
    );
    await all.mergeCompanies(last, stays);
    const company = { kind: "new", id: randomUUID(), name: "Another" } as const;
    const id = await all.addContact("Ren", { emails: ["ren@falcon.example"], company });
    await expect(all.contact(id)).resolves.toMatchObject({ company: { id: last } });
  });

  it("needs two that are there, for someone who is there", async () => {
    const all = await team();
    const elsewhere = await team();
    const [stays, trashed] = [await all.addCompany("Kestrel"), await all.addCompany("Falcon")];
    const { workspaceId } = all;
    await ana.ask(endpoints.trashCompany, { workspaceId, companyId: trashed }, null);
    const secret = await elsewhere.addCompany("Osprey");
    const stranger = await person("Nia");
    const input = { take: [], state: "" };
    const ask = async (otherId: string, who = ana, companyId = stays) => {
      const target = { workspaceId, companyId, otherId };
      const answers = [
        await outcome(who.call(endpoints.previewCompanyMerge, target, null)),
        await outcome(who.call(endpoints.mergeCompanies, target, input)),
      ];
      expect(answers[0]).toEqual(answers[1]);
      return answers[0];
    };
    const missing = problem(404, "not_found");
    expect(await ask(stays)).toEqual(problem(400, "invalid"));
    expect(await ask(trashed)).toEqual(missing);
    expect(await ask(stays, ana, trashed)).toEqual(missing);
    expect(await ask(secret)).toEqual(missing);
    expect(await ask(randomUUID())).toEqual(missing);
    expect(await ask(trashed, stranger)).toEqual(missing);
  });

  it("keeps as news what someone has not seen yet, and who follows", async () => {
    const all = await team();
    const { workspaceId } = all;
    const [stays, other] = [await all.addCompany("Kestrel"), await all.addCompany("Falcon")];
    const [ofStays, ofOther] = [stays, other].map((id) => ({ kind: "company" as const, id }));
    await all.say(sam, ofOther!, "Seen.");
    await all.say(sam, ofStays!, "Seen too.");
    for (const [about, through] of [
      [ofStays!, 1],
      [ofOther!, 1],
    ] as const) {
      await ana.ask(endpoints.readSalesNews, { workspaceId }, { about, through });
    }
    await all.say(sam, ofOther!, "Not seen.");
    await all.mergeCompanies(stays, other);
    const news = async (who: Person) =>
      (await who.ask(endpoints.inbox, { workspaceId }, null)).sales.flatMap(({ about, items }) =>
        items.map((item) => [about.id, item.kind === "comment" ? item.text : null]),
      );
    await expect(news(ana)).resolves.toEqual([[stays, "Not seen."]]);
    await expect(news(sam)).resolves.toEqual([]);
    await expect(all.company(stays)).resolves.toMatchObject({ news: 3, following: true });
    await all.say(ana, ofStays!, "And now?");
    await expect(news(sam)).resolves.toEqual([[stays, "And now?"]]);
  });

  it("leaves an agent the thread of the one that stays", async () => {
    const all = await team();
    const { workspaceId } = all;
    const cleo = await all.addAgent("Cleo");
    const [stays, other] = [await all.addCompany("Kestrel"), await all.addCompany("Falcon")];
    const own = await all.callAgent(sam, cleo, stays, "look into it");
    const old = await all.callAgent(sam, cleo, other, "look into this one");
    const target = { workspaceId, companyId: stays, otherId: other };
    await expect(ana.ask(endpoints.previewCompanyMerge, target, null)).resolves.toMatchObject({
      agents: ["Cleo"],
      moves: { contacts: 0, deals: 0, projects: 0, issues: 0, activity: 1 },
    });
    const { threads } = await all.mergeCompanies(stays, other);
    expect(threads.map(({ id }) => id)).toEqual([own]);
    await expect(
      sam.ask(endpoints.thread, { workspaceId, conversationId: old }, null),
    ).resolves.toMatchObject({ sales: null, title: "Work on Falcon" });
    await expect(all.callAgent(sam, cleo, stays, "go on")).resolves.toBe(own);
  });

  it("follows in a view that has the other one as its customer", async () => {
    const all = await team();
    const { workspaceId } = all;
    const [stays, other] = [await all.addCompany("Kestrel"), await all.addCompany("Falcon")];
    const views = [[other], [stays, other], [stays]];
    for (const customer of views) {
      const settings = viewOf({ customer });
      await ana.ask(endpoints.createView, { workspaceId }, { ...newView(), settings });
    }
    await all.mergeCompanies(stays, other);
    const { views: saved } = await ana.ask(endpoints.issues, { workspaceId }, { since: null });
    expect(saved.map(({ settings }) => settings.customer)).toEqual([[stays], [stays], [stays]]);
  });

  it("follows in a view of deals that has the other one as its company", async () => {
    const all = await team();
    const { workspaceId } = all;
    const [stays, other] = [await all.addCompany("Kestrel"), await all.addCompany("Falcon")];
    for (const [name, company] of Object.entries({
      "1 other": [other],
      "2 both": [stays, other],
      "3 stays": [stays],
      "4 none": [],
    })) {
      const settings = {
        ...noDealFilter,
        company,
        view: "all" as const,
        order: "closes" as const,
        layout: "table" as const,
      };
      await ana.ask(
        endpoints.createView,
        { workspaceId },
        { id: randomUUID(), kind: "deal", name, settings },
      );
    }
    await all.mergeCompanies(stays, other);
    const { views } = await ana.ask(endpoints.deals, { workspaceId }, null);
    expect(views.map(({ settings, revision }) => [settings.company, revision])).toEqual([
      [[stays], 2],
      [[stays], 2],
      [[stays], 1],
      [[], 1],
    ]);
  });
});

describe.concurrent("two contacts that become one", () => {
  it("keep everything that leads to either of them", async () => {
    const all = await team();
    const [own, more] = [
      await all.addField("contact", "Language"),
      await all.addField("contact", "Birthday"),
    ];
    const kestrel = await all.addCompany("Kestrel");
    const [stays, other] = [
      await all.addContact("Ren Ito", {
        company: at(kestrel),
        emails: ["ren@kestrel.example"],
        role: "Buyer",
      }),
      await all.addContact("R. Ito", {
        company: at(kestrel),
        emails: ["ito@else.example", "r@else.example"],
        phone: "+43 1 234",
        role: "Head of buying",
        doNotContact: true,
      }),
    ];
    await all.mergeContacts(other, await all.addContact("Ito"));
    await all.addDeal("Portal", kestrel, { contactIds: [stays] });
    const dealId = await all.addDeal("Pilot", kestrel, { contactIds: [other], sentById: other });
    await ana.ask(
      endpoints.changeDeal,
      { workspaceId: all.workspaceId, dealId },
      { property: "mainContact", from: null, to: other },
    );
    await all.changeCompany(kestrel, { property: "mainContact", from: null, to: other });
    await all.changeContact(stays, { property: "field", fieldId: own, from: null, to: "German" });
    await all.changeContact(other, { property: "field", fieldId: more, from: null, to: "In May" });
    const about = { kind: "company", id: kestrel } as const;
    await all.say(sam, about, "Both were there.", [stays, other]);
    await all.say(sam, about, "Asks for a pilot.", [other]);
    await all.bringIn("contact", "Email,Link\nito@else.example,https://example.com/ito");

    const before = [await rowsWith("contact", stays), await rowsWith("contact", other)] as const;
    expect([...before[1]].filter(([, count]) => count === 0)).toEqual([]);
    const merged = await all.mergeContacts(stays, other, ["role", "email"]);
    const after = await rowsWith("contact", stays);
    const sum = (key: string) => (before[0].get(key) ?? 0) + (before[1].get(key) ?? 0);
    expect(Object.fromEntries(after)).toEqual({
      ...Object.fromEntries([...after.keys()].map((key) => [key, sum(key)])),
      // Both took part in one call, the other one is a former one now, and the merge is an event.
      "sales_activity_contact.contact_id": 2,
      "former_customer.contact_id": 2,
      "work_event.contact_id": sum("work_event.contact_id") + 1,
      "passage.contact_id": 1,
    });
    expect(merged).toMatchObject({
      id: stays,
      name: "Ren Ito",
      role: "Head of buying",
      phone: "+43 1 234",
      link: "https://example.com/ito",
      emails: ["ito@else.example", "ren@kestrel.example", "r@else.example"],
      isMain: true,
      doNotContact: true,
      fields: { [own]: "German", [more]: "In May" },
    });
    await expect(all.contact(other)).resolves.toMatchObject({ id: stays });
    const deal = await ana.ask(endpoints.deal, { workspaceId: all.workspaceId, dealId }, null);
    expect(deal).toMatchObject({
      mainContact: { id: stays },
      sentBy: { id: stays },
      contacts: [{ id: stays }],
    });
    // What names the other one says the name of today.
    const { activity } = await all.company(kestrel);
    expect(activity.find(({ kind }) => kind === "mainContact")).toMatchObject({
      to: { name: "Ren Ito" },
    });
  });

  it("leaves the company that nobody chose without them as its main contact", async () => {
    const all = await team();
    const [kestrel, falcon] = [await all.addCompany("Kestrel"), await all.addCompany("Falcon")];
    const [stays, other] = [
      await all.addContact("Ren Ito", { company: at(kestrel), emails: ["ren@kestrel.example"] }),
      await all.addContact("R. Ito", { company: at(falcon), emails: ["ren@falcon.example"] }),
    ];
    await all.changeCompany(kestrel, { property: "mainContact", from: null, to: stays });
    await all.changeCompany(falcon, { property: "mainContact", from: null, to: other });
    await expect(all.mergeContacts(stays, other, ["company"])).resolves.toMatchObject({
      company: { id: falcon },
      isMain: true,
    });
    const { mainContact, contacts, activity } = await all.company(kestrel);
    expect({ mainContact, names: names(contacts) }).toEqual({ mainContact: null, names: [] });
    expect(activity.at(-1)).toMatchObject({
      kind: "mainContact",
      from: { name: "Ren Ito" },
      to: null,
    });
  });
});
