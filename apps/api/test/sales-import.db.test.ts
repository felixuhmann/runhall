import { randomUUID } from "node:crypto";
import { api, endpoints, noDealFilter, todayIn } from "@company/shared";
import type {
  ChangeFieldSettings,
  ImportInput,
  SalesImportDetail,
  SalesKind,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { DAY, found, join, outcome, person, problem, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  return workspaceId;
}
const csv = (rows: Array<Array<string>>, delimiter = ",") =>
  rows
    .map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(delimiter))
    .join("\r\n");

const preview = async (
  workspaceId: string,
  kind: SalesKind,
  content: string,
  more: { columns?: ImportInput["columns"]; stages?: ImportInput["stages"] } = {},
) => {
  const { id: fileId } = await ana.upload(workspaceId, "Clients and leads.csv", content);
  const input = { kind, fileId, columns: null, stages: {}, ...more };
  return { input, seen: await ana.ask(api.salesImports.preview, { workspaceId }, input) };
};
/** As the screen does it: a preview, and then the same with an ID. */
const bringIn = async (...[workspaceId, kind, content, more]: Parameters<typeof preview>) => {
  const { input, seen } = await preview(workspaceId, kind, content, more);
  const columns = seen.columns.map(({ to }) => to);
  const request = { ...input, columns, id: randomUUID() };
  return { seen, request, done: await ana.ask(api.salesImports.start, { workspaceId }, request) };
};
const undo = (workspaceId: string, importId: string, by = ana) =>
  by.ask(api.salesImports.undo, { workspaceId, importId }, null);
const listCompanies = (workspaceId: string) => ana.ask(endpoints.companies, { workspaceId }, null);
const listContacts = (workspaceId: string) => ana.ask(endpoints.contacts, { workspaceId }, null);
const listDeals = (workspaceId: string) => ana.ask(endpoints.deals, { workspaceId }, null);
const names = ({ changed }: SalesImportDetail) => changed.map(({ name }) => name);
const addContact = (workspaceId: string, name: string, email: string, company: string | null) =>
  ana.ask(
    endpoints.createContact,
    { workspaceId },
    {
      id: randomUUID(),
      name,
      role: null,
      company:
        company === null ? { kind: "none" } : { kind: "new", id: randomUUID(), name: company },
      emails: [email],
      phone: null,
      link: null,
      ownerId: null,
      doNotContact: false,
    },
  );

const TABLES = [
  "company",
  "contact",
  "contact_email",
  "deal",
  "deal_contact",
  "company_label",
  "deal_label",
  "sales_field",
  "sales_field_choice",
  "sales_field_value",
  "sales_follower",
  "work_event",
  "passage",
];
/** Every row of Sales, whoever can see it. The IDs of passages change whenever they are made again. */
const everything = (workspaceId: string) =>
  unrestricted(async (tx) => {
    const rows = await Promise.all(
      TABLES.map((table) =>
        tx.$queryRawUnsafe<Array<{ row: string }>>(
          `SELECT (to_jsonb(t) ${table === "passage" ? "- 'id' - 'meaning'" : ""})::text AS "row"
           FROM "${table}" t WHERE t."workspace_id" = $1::uuid ORDER BY 1`,
          workspaceId,
        ),
      ),
    );
    return Object.fromEntries(
      TABLES.map((table, index) => [table, rows[index]?.map(({ row }) => row)]),
    );
  });

const HEADER = ["Name", "E-Mail", "Company", "Position", "Status"];
/** 23 that are known, 8 that are empty and 181 that are new, of 40 companies. */
const clients = () => [
  HEADER,
  ...Array.from({ length: 23 }, (_, n) => [
    `Known ${n}`,
    `known${n}@known${n % 5}.example`,
    `Known ${n % 5}`,
    "Buyer",
    "warm",
  ]),
  ...Array.from({ length: 8 }, () => ["", "", "", "", ""]),
  ...Array.from({ length: 181 }, (_, n) => [
    `New ${n}`,
    `new${n}@firm${n % 40}.example`,
    n % 2 === 0 ? `Firm ${n % 40}` : `firm${n % 40}.example`,
    n % 3 === 0 ? "" : "Practice manager",
    n % 2 === 0 ? "warm" : "cold",
  ]),
];

describe("a file with contacts", () => {
  it("imports 212 rows once, and undoing brings back everything as it was", async () => {
    const workspaceId = await team();
    for (let n = 0; n < 23; n += 1) {
      await addContact(
        workspaceId,
        `Known ${n}`,
        `known${n}@known${n % 5}.example`,
        `Known ${n % 5}`,
      );
    }
    const before = await everything(workspaceId);
    const columns = ["name", "email", "company", "role", "new:choice"];
    const { seen, request, done } = await bringIn(workspaceId, "contact", csv(clients(), ";"), {
      columns,
    });
    expect(seen).toMatchObject({
      file: "Clients and leads.csv",
      rowCount: 212,
      newCount: 181,
      knownCount: 23,
      filledCount: 23,
      repeatedCount: 0,
      leftOutCount: 8,
      companyCount: 40,
      usedCompanyCount: 40,
      leftOut: [{ reason: "empty", count: 8, rows: [25, 26, 27, 28, 29, 30, 31, 32] }],
      ignored: [],
    });
    expect(done).toMatchObject({
      kind: "contact",
      newCount: 181,
      knownCount: 23,
      leftOutCount: 8,
      companyCount: 40,
      by: { name: "Ana" },
      isUndone: false,
      daysLeft: 30,
      changed: [],
      fields: [{ name: "Status", stays: false }],
    });
    const contacts = await listContacts(workspaceId);
    expect(contacts).toHaveLength(204);
    expect(contacts.find(({ name }) => name === "Known 7")).toMatchObject({ role: "Buyer" });
    const companies = await listCompanies(workspaceId);
    expect(companies).toHaveLength(45);
    expect(companies.find(({ name }) => name === "Firm 4")).toMatchObject({
      domain: "firm4.example",
      relationship: "prospect",
      owner: null,
      contactCount: 5,
    });

    // The same request again, and the same file again.
    await expect(ana.ask(api.salesImports.start, { workspaceId }, request)).resolves.toEqual(done);
    const [status] = (await ana.ask(api.salesFields.list, { workspaceId }, null)).map(
      ({ id }) => `field:${id}`,
    );
    const again = await bringIn(workspaceId, "contact", csv(clients(), ";"), {
      columns: [...columns.slice(0, 4), status ?? null],
    });
    expect(again.seen).toMatchObject({
      newCount: 0,
      knownCount: 204,
      filledCount: 0,
      companyCount: 0,
    });
    await expect(listContacts(workspaceId)).resolves.toEqual(contacts);
    await expect(listCompanies(workspaceId)).resolves.toEqual(companies);

    await expect(undo(workspaceId, again.done.id)).resolves.toMatchObject({ isUndone: true });
    const undone = await undo(workspaceId, done.id, sam);
    expect(undone).toMatchObject({ isUndone: true, changed: [] });
    await expect(everything(workspaceId)).resolves.toEqual(before);
    await expect(undo(workspaceId, done.id)).resolves.toEqual(undone);
    await expect(ana.ask(api.salesImports.list, { workspaceId }, null)).resolves.toEqual(
      [again.done, done].map(({ changed: _, fields: _fields, ...it }) => ({
        ...it,
        isUndone: true,
      })),
    );
  });

  it("fills only what is empty, tells nobody, and says in the activity that it was imported", async () => {
    const workspaceId = await team();
    const { id } = await addContact(workspaceId, "Ren Ito", "ren@northstar.example", "Northstar");
    await ana.ask(
      endpoints.changeContact,
      { workspaceId, contactId: id },
      { property: "role", from: null, to: "Founder" },
    );
    const { done } = await bringIn(
      workspaceId,
      "contact",
      csv([
        ["Name", "Email", "Role", "Phone", "Owner"],
        ["Someone", "ren@northstar.example", "Buyer", "+43 1 234", "Sam"],
        ["Lea", "lea@else.example", "", "", "Sam"],
      ]),
    );
    const contact = await ana.ask(endpoints.contact, { workspaceId, contactId: id }, null);
    expect(contact).toMatchObject({
      name: "Ren Ito",
      role: "Founder",
      phone: "+43 1 234",
      owner: { name: "Sam" },
      company: { name: "Northstar" },
    });
    expect(contact.activity.map(({ kind }) => kind)).toEqual(["created", "role", "imported"]);
    expect(contact.activity.at(-1)).toMatchObject({
      by: { name: "Ana" },
      file: "Clients and leads.csv",
    });
    const inbox = await sam.ask(endpoints.inbox, { workspaceId }, null);
    expect(JSON.stringify(inbox)).not.toContain("Ren Ito");
    await undo(workspaceId, done.id);
    const now = await ana.ask(endpoints.contact, { workspaceId, contactId: id }, null);
    expect(now).toMatchObject({ role: "Founder", phone: null, owner: null });
    expect(now.activity.map(({ kind }) => kind)).toEqual(["created", "role"]);
  });

  it("leaves what somebody changed since when it is undone, and lists it", async () => {
    const workspaceId = await team();
    const { done } = await bringIn(
      workspaceId,
      "contact",
      csv([
        ["Name", "Email", "Company"],
        ["Changed", "changed@one.example", "One"],
        ["Same", "same@one.example", "One"],
        ["Called", "called@two.example", "Two"],
        ["Alone", "alone@three.example", "Three"],
        ["Lost", "lost@four.example", "Four"],
      ]),
    );
    const contacts = await listContacts(workspaceId);
    const contactId = (name: string) => contacts.find((it) => it.name === name)!.id;
    await sam.ask(
      endpoints.changeContact,
      { workspaceId, contactId: contactId("Changed") },
      { property: "role", from: null, to: "Buyer" },
    );
    const companies = await listCompanies(workspaceId);
    const companyId = (name: string) => companies.find((it) => it.name === name)!.id;
    await sam.ask(
      api.salesActivity.log,
      { workspaceId },
      {
        id: randomUUID(),
        about: { kind: "company", id: companyId("Two") },
        kind: "call",
        body: "They want to start.",
        day: "2026-12-01",
        contactIds: [contactId("Called")],
      },
    );
    await sam.ask(endpoints.trashCompany, { workspaceId, companyId: companyId("Four") }, null);
    const stay = ["Called", "Changed", "Four", "Lost", "One", "Two"];
    await expect(
      ana.ask(api.salesImports.read, { workspaceId, importId: done.id }, null).then(names),
    ).resolves.toEqual(stay);
    const undone = await undo(workspaceId, done.id);
    expect(names(undone)).toEqual(stay);
    expect(undone.changed.find(({ name }) => name === "Two")).toEqual({
      kind: "company",
      id: companyId("Two"),
      name: "Two",
    });
    expect((await listContacts(workspaceId)).map(({ name }) => name)).toEqual([
      "Called",
      "Changed",
    ]);
    expect((await listCompanies(workspaceId)).map(({ name }) => name)).toEqual(["One", "Two"]);
  });

  it("undoes the last import and then the one before it", async () => {
    const workspaceId = await team();
    const before = await everything(workspaceId);
    const first = await bringIn(
      workspaceId,
      "company",
      csv([
        ["Name", "Website"],
        ["Harbor", "harbor.example"],
      ]),
    );
    const between = await everything(workspaceId);
    const second = await bringIn(
      workspaceId,
      "company",
      csv([
        ["Name", "Website", "About"],
        ["Harbor", "harbor.example", "Ships"],
      ]),
    );
    expect(second.seen).toMatchObject({ newCount: 0, knownCount: 1, filledCount: 1 });
    await expect(
      ana.ask(api.salesImports.read, { workspaceId, importId: first.done.id }, null),
    ).resolves.toMatchObject({ changed: [{ name: "Harbor" }] });
    await undo(workspaceId, second.done.id);
    await expect(everything(workspaceId)).resolves.toEqual(between);
    await undo(workspaceId, first.done.id);
    await expect(everything(workspaceId)).resolves.toEqual(before);
  });
});

describe("a file with deals", () => {
  const deals = [
    [
      "Name",
      "Company",
      "Stage",
      "Value once",
      "Value a month",
      "Closing day",
      "Contacts",
      "Source",
      "Labels",
      "Description",
    ],
    [
      "Portal",
      "Northstar",
      "Qualified",
      "128500",
      "1800.5",
      "2027-01-29",
      "Ren Ito",
      "Referral",
      "",
      "Two\nlines",
    ],
    ["Website", "Harbor", "won", "", "", "", "", "", "", ""],
  ];

  it("imports them with their companies, and takes both back", async () => {
    const workspaceId = await team();
    const ren = await addContact(workspaceId, "Ren Ito", "ren@northstar.example", "Northstar");
    const before = await everything(workspaceId);
    const { stages } = await listDeals(workspaceId);
    const lead = stages.find(({ name }) => name === "Lead")!;
    const { seen, done } = await bringIn(workspaceId, "deal", csv(deals), {
      stages: { won: lead.id },
    });
    expect(seen).toMatchObject({
      newCount: 2,
      companyCount: 1,
      stages: [{ name: "won", count: 1, to: lead.id }],
      ignored: [],
    });
    const list = await listDeals(workspaceId);
    expect(list.deals).toMatchObject([
      {
        name: "Portal",
        company: { name: "Northstar" },
        stage: { name: "Qualified" },
        once: 12_850_000,
        monthly: 180_050,
        closesOn: "2027-01-29",
        source: "referral",
        mainContact: { id: ren.id },
        state: "open",
        addedOn: todayIn("UTC", new Date()),
      },
      { name: "Website", company: { name: "Harbor" }, stage: { name: "Lead" } },
    ]);
    const again = await bringIn(workspaceId, "deal", csv(deals));
    // Nobody says this time what “won” means, so that row is nothing for the open deal.
    expect(again.seen).toMatchObject({
      newCount: 0,
      knownCount: 1,
      filledCount: 0,
      leftOut: [{ reason: "no_stage", count: 1, rows: [3] }],
    });
    await undo(workspaceId, done.id);
    await expect(everything(workspaceId)).resolves.toEqual(before);
  });

  it("gives a known deal what it has not, and takes only that back", async () => {
    const workspaceId = await team();
    await addContact(workspaceId, "Ren Ito", "ren@northstar.example", "Northstar");
    await bringIn(
      workspaceId,
      "deal",
      csv([
        ["Name", "Company", "Stage"],
        ["Portal", "Northstar", "Lead"],
      ]),
    );
    const before = await everything(workspaceId);
    const { done } = await bringIn(workspaceId, "deal", csv(deals.slice(0, 2)));
    const [deal] = (await listDeals(workspaceId)).deals;
    expect(deal).toMatchObject({
      stage: { name: "Lead" },
      once: 12_850_000,
      mainContact: { name: "Ren Ito" },
    });
    await undo(workspaceId, done.id);
    await expect(everything(workspaceId)).resolves.toEqual(before);
  });
});

/** A file whose two last columns become fields, of a company that is here and of a new one. */
async function withFields() {
  const workspaceId = await team();
  const { id: knownId } = await ana.ask(
    endpoints.createCompany,
    { workspaceId },
    {
      id: randomUUID(),
      name: "Harbor",
      website: null,
      about: null,
      relationship: "prospect",
      ownerId: null,
      labelIds: [],
    },
  );
  const { done } = await bringIn(
    workspaceId,
    "company",
    csv([
      ["Name", "Size", "Status"],
      ["Harbor", "12", "warm"],
      ["Kestrel", "14", "cold"],
    ]),
    { columns: ["name", "new:number", "new:choice"] },
  );
  const target = { workspaceId, importId: done.id };
  const [size, status] = await ana.ask(api.salesFields.list, { workspaceId }, null);
  return {
    workspaceId,
    knownId,
    size: size!,
    status: status!,
    settings: (input: ChangeFieldSettings) =>
      ana.ask(api.salesFields.changeSettings, { workspaceId }, input),
    fields: async () => (await ana.ask(api.salesImports.read, target, null)).fields,
    undo: () => undo(workspaceId, done.id),
    left: async () =>
      (await ana.ask(api.salesFields.list, { workspaceId }, null)).map(({ name }) => name),
  };
}
type Made = Awaited<ReturnType<typeof withFields>>;

describe("the new fields of an import", () => {
  it("go when it is undone and nobody touched them", async () => {
    const { size, status, fields, undo: takeBack, left } = await withFields();
    await expect(fields()).resolves.toEqual([
      { id: size.id, name: "Size", stays: false },
      { id: status.id, name: "Status", stays: false },
    ]);
    await expect(takeBack()).resolves.toMatchObject({ changed: [], fields: [] });
    await expect(left()).resolves.toEqual([]);
  });

  it.each<[string, Array<string>, (made: Made) => ChangeFieldSettings]>([
    [
      "has another name",
      ["Seats"],
      ({ size }) => ({ change: "renameField", id: size.id, from: "Size", to: "Seats" }),
    ],
    [
      "has one more choice",
      ["Status"],
      ({ status }) => ({
        change: "addChoice",
        fieldId: status.id,
        id: randomUUID(),
        name: "hot",
      }),
    ],
    [
      "has a choice with another name",
      ["Status"],
      ({ status: { id: fieldId, choices } }) => ({
        change: "renameChoice",
        fieldId,
        id: choices[0]!.id,
        from: "warm",
        to: "Hot",
      }),
    ],
    [
      "has its choices in another order",
      ["Status"],
      ({ status: { id: fieldId, choices } }) => {
        const from = choices.map(({ id }) => id);
        return { change: "orderChoices", fieldId, from, to: from.toReversed() };
      },
    ],
    [
      "has one choice less",
      // Kestrel lost its value by that, so it was changed since and keeps its size.
      ["Size", "Status"],
      ({ status: { id: fieldId, choices } }) => ({
        change: "deleteChoice",
        fieldId,
        id: choices[1]!.id,
      }),
    ],
  ])("stay when one %s", async (_, staying, change) => {
    const made = await withFields();
    await made.settings(change(made));
    const stay = staying.map((name) => ({ name, stays: true }));
    expect((await made.fields()).filter(({ stays }) => stays)).toMatchObject(stay);
    expect((await made.undo()).fields).toMatchObject(stay);
    await expect(made.left()).resolves.toEqual(staying);
  });

  it("stay when somebody ordered them, and those that did not move go", async () => {
    const {
      workspaceId,
      size,
      status,
      settings,
      fields,
      left,
      undo: takeBack,
    } = await withFields();
    await settings({
      change: "addField",
      id: randomUUID(),
      kind: "company",
      name: "Region",
      type: "text",
      choices: [],
    });
    const from = (await ana.ask(api.salesFields.list, { workspaceId }, null)).map(({ id }) => id);
    const to = [size.id, from[2]!, status.id];
    await settings({ change: "orderFields", kind: "company", from, to });
    await expect(fields()).resolves.toMatchObject([
      { name: "Size", stays: false },
      { name: "Status", stays: true },
    ]);
    await takeBack();
    await expect(left()).resolves.toEqual(["Region", "Status"]);
  });

  it("leave the saved views of deals when they go", async () => {
    const workspaceId = await team();
    const { done } = await bringIn(
      workspaceId,
      "deal",
      csv([
        ["Name", "Company", "Stage", "Hours"],
        ["Portal", "Northstar", "Lead", "12"],
      ]),
      { columns: ["name", "company", "stage", "new:number"] },
    );
    const [hours] = await ana.ask(api.salesFields.list, { workspaceId }, null);
    const fields = [{ by: "range" as const, fieldId: hours!.id, from: 10, to: null }];
    const settings = { ...noDealFilter, view: "all" as const, layout: "table" as const };
    const view = { id: randomUUID(), kind: "deal" as const, name: "Large" };
    await ana.ask(
      api.views.create,
      { workspaceId },
      { ...view, settings: { ...settings, fields, order: hours!.id } },
    );
    await undo(workspaceId, done.id);
    expect((await listDeals(workspaceId)).views).toEqual([
      { ...view, settings: { ...settings, order: "closes" }, revision: 2 },
    ]);
  });

  it("stay when something still has a value, also in Trash", async () => {
    const { workspaceId, knownId, size, fields, left, undo: takeBack } = await withFields();
    const target = { workspaceId, companyId: knownId };
    await ana.ask(endpoints.changeCompany, target, {
      property: "field",
      fieldId: size.id,
      from: 12,
      to: 13,
    });
    // The value that the file gave it for Status stays with it too.
    await ana.ask(endpoints.trashCompany, target, null);
    await expect(fields()).resolves.toMatchObject([
      { name: "Size", stays: true },
      { name: "Status", stays: true },
    ]);
    await takeBack();
    await expect(left()).resolves.toEqual(["Size", "Status"]);
    await ana.ask(endpoints.restoreCompany, target, null);
    const { fields: values } = await ana.ask(endpoints.company, target, null);
    expect(values).toMatchObject({ [size.id]: 13 });
  });
});

describe("who and what", () => {
  const rows = csv([
    ["Name", "Status"],
    ["Ida", "warm"],
  ]);

  it("lets everyone import and undo, but only admins add fields", async () => {
    const workspaceId = await team();
    const { id: fileId } = await sam.upload(workspaceId, "a.csv", rows);
    const send = (columns: Array<string | null>, by = sam) =>
      outcome(
        by.call(
          api.salesImports.start,
          { workspaceId },
          { id: randomUUID(), kind: "contact", fileId, columns, stages: {} },
        ),
      );
    await expect(send(["name", "new:text"])).resolves.toEqual(problem(403, "forbidden"));
    await expect(send(["name", "nothing"])).resolves.toEqual(problem(400, "invalid"));
    // Nobody imports what someone else uploaded.
    await expect(send(["name", null], ana)).resolves.toEqual(problem(409, "file_gone"));
    await expect(listContacts(workspaceId)).resolves.toEqual([]);
    expect((await send(["name", null]))[0]).toBe(200);
    await expect(listContacts(workspaceId)).resolves.toMatchObject([{ name: "Ida" }]);
  });

  it("says why it cannot read a file", async () => {
    const workspaceId = await team();
    const answer = async (content: string) => {
      const { id: fileId } = await ana.upload(workspaceId, "a.csv", content);
      return outcome(
        ana.call(
          api.salesImports.preview,
          { workspaceId },
          { kind: "contact", fileId, columns: null, stages: {} },
        ),
      );
    };
    await expect(answer("Name,City")).resolves.toEqual([
      422,
      JSON.stringify({
        error: "file_unreadable",
        detail: "This file has no rows below its header.",
      }),
    ]);
    await expect(answer(`Name\n${"Ida\n".repeat(10_001)}`)).resolves.toEqual([
      422,
      JSON.stringify({
        error: "file_unreadable",
        detail: "This file has 10,001 rows. Import 10,000 at a time.",
      }),
    ]);
  });

  it("forgets an import after 30 days, and keeps it from others before", async () => {
    const workspaceId = await team();
    const { done } = await bringIn(workspaceId, "contact", rows);
    const other = await person("Eve");
    const target = { workspaceId, importId: done.id };
    const missing = problem(404, "not_found");
    await expect(outcome(other.call(api.salesImports.read, target, null))).resolves.toEqual(
      missing,
    );
    await expect(outcome(other.call(api.salesImports.undo, target, null))).resolves.toEqual(
      missing,
    );
    const elsewhere = await found(other);
    await expect(
      outcome(other.call(api.salesImports.undo, { ...target, workspaceId: elsewhere }, null)),
    ).resolves.toEqual(missing);
    // Its events are as old as it is. Every later one would count as a change since.
    const changed = await unrestricted(async (tx) => {
      const back = `${30 * DAY} milliseconds`;
      await tx.$executeRaw`
        UPDATE "sales_import" SET "created_at" = "created_at" - ${back}::interval WHERE "id" = ${done.id}::uuid`;
      await tx.$executeRaw`
        UPDATE "work_event" SET "created_at" = "created_at" - ${back}::interval WHERE "workspace_id" = ${workspaceId}::uuid`;
      const [contact] = await tx.contact.findMany({ where: { workspaceId } });
      await tx.workEvent.create({
        data: { workspaceId, contactId: contact!.id, actorId: ana.id, kind: "role", detail: {} },
      });
      await tx.$executeRaw`SELECT set_config('app.workspace_id', ${workspaceId}, true)`;
      const rows = await tx.$queryRaw<Array<object>>`
        SELECT * FROM changed_since_import(${done.id}::uuid)`;
      await tx.workEvent.deleteMany({ where: { workspaceId, kind: "role" } });
      return rows;
    });
    expect(changed).toEqual([]);
    await expect(outcome(ana.call(api.salesImports.undo, target, null))).resolves.toEqual(missing);
    await expect(ana.ask(api.salesImports.list, { workspaceId }, null)).resolves.toEqual([]);
    await expect(listContacts(workspaceId)).resolves.toHaveLength(1);
  });
});

it("imports 5,000 rows without holding up the others for long", async () => {
  // As right after an import, when PostgreSQL still plans for the few rows that it saw before.
  await bringIn(await team(), "contact", csv(clients()));
  await unrestricted(async (tx) => {
    for (const table of [...TABLES, "sales_import", "sales_import_record"]) {
      await tx.$executeRawUnsafe(`ALTER TABLE "${table}" SET (autovacuum_enabled = off)`);
    }
    await tx.$executeRaw`ANALYZE`;
  });
  const workspaceId = await team();
  const many = csv([
    HEADER,
    ...Array.from({ length: 5000 }, (_, n) => [
      `Person ${n}`,
      `person${n}@firm${n % 1500}.example`,
      `Firm ${n % 1500}`,
      "Practice manager",
      "warm",
    ]),
  ]);
  const { input, seen } = await preview(workspaceId, "contact", many);
  expect(seen).toMatchObject({ newCount: 5000, companyCount: 1500 });
  const request = { ...input, columns: seen.columns.map(({ to }) => to), id: randomUUID() };
  const measured = async (work: () => Promise<SalesImportDetail>) => {
    let isDone = false;
    const working = work().finally(() => {
      isDone = true;
    });
    let longest = 0;
    while (!isDone) {
      const start = performance.now();
      await addContact(workspaceId, "Meanwhile", `${randomUUID()}@else.example`, null);
      longest = Math.max(longest, performance.now() - start);
    }
    await working;
    return Math.round(longest);
  };
  const importing = await measured(() => ana.ask(api.salesImports.start, { workspaceId }, request));
  // The same people once more, who get a phone number.
  const columns = request.columns.map((to) => (to === "role" ? "phone" : to));
  const phones = many.replaceAll("Practice manager", "+43 1 234567");
  const again = await preview(workspaceId, "contact", phones, { columns });
  expect(again.seen).toMatchObject({ newCount: 0, filledCount: 5000 });
  const id = randomUUID();
  const filling = await measured(() =>
    ana.ask(api.salesImports.start, { workspaceId }, { ...again.input, columns, id }),
  );
  const emptying = await measured(() => undo(workspaceId, id));
  const undoing = await measured(() => undo(workspaceId, request.id));
  process.stdout.write(
    `Others waited ${importing} ms for the import and ${undoing} ms for undoing it, and ${filling} and ${emptying} ms when all were known.\n`,
  );
  await expect(listCompanies(workspaceId)).resolves.toEqual([]);
  expect(Math.max(importing, filling, emptying, undoing)).toBeLessThan(15_000);
});
