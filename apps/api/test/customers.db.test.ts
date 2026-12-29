import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type {
  ChangeCompanyInput,
  ChangeContactInput,
  Company,
  Contact,
  CreateCompanyInput,
  CreateContactInput,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addPage, DAY, found, join, outcome, person, problem, unrestricted } from "./harness.ts";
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

const newCompany = (input: Partial<CreateCompanyInput> = {}): CreateCompanyInput => ({
  id: randomUUID(),
  name: "Northstar",
  website: null,
  about: null,
  relationship: "prospect",
  ownerId: null,
  labelIds: [],
  ...input,
});
const newContact = (input: Partial<CreateContactInput> = {}): CreateContactInput => ({
  id: randomUUID(),
  name: "Ren Ito",
  role: null,
  company: { kind: "none" },
  emails: [],
  phone: null,
  link: null,
  ownerId: null,
  doNotContact: false,
  ...input,
});
const named = (name = "Northstar") => ({ kind: "new", id: randomUUID(), name }) as const;
const at = (id: string) => ({ kind: "known", id }) as const;

const sendCompany = (author: Person, workspaceId: string, input: CreateCompanyInput) =>
  author.call(endpoints.createCompany, { workspaceId }, input);
const sendContact = (author: Person, workspaceId: string, input: CreateContactInput) =>
  author.call(endpoints.createContact, { workspaceId }, input);
const addCompany = (workspaceId: string, input: Partial<CreateCompanyInput> = {}) =>
  ana.ask(endpoints.createCompany, { workspaceId }, newCompany(input));
const addContact = (workspaceId: string, input: Partial<CreateContactInput> = {}) =>
  ana.ask(endpoints.createContact, { workspaceId }, newContact(input));
const readCompany = (workspaceId: string, companyId: string, reader = ana) =>
  reader.ask(endpoints.company, { workspaceId, companyId }, null);
const readContact = (workspaceId: string, contactId: string, reader = ana) =>
  reader.ask(endpoints.contact, { workspaceId, contactId }, null);
const changeCompany = (
  editor: Person,
  workspaceId: string,
  companyId: string,
  input: ChangeCompanyInput,
) => editor.call(endpoints.changeCompany, { workspaceId, companyId }, input);
const changeContact = (
  editor: Person,
  workspaceId: string,
  contactId: string,
  input: ChangeContactInput,
) => editor.call(endpoints.changeContact, { workspaceId, contactId }, input);
const trashCompany = (workspaceId: string, companyId: string) =>
  ana.ask(endpoints.trashCompany, { workspaceId, companyId }, null);
const trashContact = (workspaceId: string, contactId: string) =>
  ana.ask(endpoints.trashContact, { workspaceId, contactId }, null);
const listCompanies = (workspaceId: string) => ana.ask(endpoints.companies, { workspaceId }, null);
const listContacts = (workspaceId: string) => ana.ask(endpoints.contacts, { workspaceId }, null);
const listTrash = (workspaceId: string) =>
  ana.ask(endpoints.trashedCustomers, { workspaceId }, null);
const said = (activity: Company["activity"] | Contact["activity"]) =>
  activity.map(({ at: _, thread: _thread, by, ...line }) => ({ ...line, by: by.name }));

const missing = problem(404, "not_found");
const refused = problem(409, "changed_elsewhere");
const invalid = problem(400, "invalid");
const known = (kind: "company" | "contact", { id, name }: Company | Contact, isTrashed = false) => [
  409,
  JSON.stringify({ error: "already_known", known: { kind, id, name, isTrashed } }),
];

describe("one of each", () => {
  it("makes one contact and one company when a request comes twice at once", async () => {
    const workspaceId = await team();
    const input = newContact({
      emails: ["Ren@Northstar.example", "ren@northstar.example"],
      company: named(),
      ownerId: sam.id,
    });
    const both = await Promise.all([
      sendContact(ana, workspaceId, input),
      sendContact(ana, workspaceId, input),
    ]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    await expect(listContacts(workspaceId)).resolves.toEqual([
      expect.objectContaining({
        id: input.id,
        emails: ["ren@northstar.example"],
        company: { id: input.company.kind === "new" && input.company.id, name: "Northstar" },
        owner: { userId: sam.id, name: "Sam" },
      }),
    ]);
    await expect(listCompanies(workspaceId)).resolves.toEqual([
      expect.objectContaining({
        name: "Northstar",
        website: null,
        domain: "northstar.example",
        relationship: "prospect",
        owner: { userId: sam.id, name: "Sam" },
        contactCount: 1,
      }),
    ]);
  });

  it("puts everyone with the same domain into one company", async () => {
    const workspaceId = await team();
    const [ren, lea] = await Promise.all([
      addContact(workspaceId, { emails: ["ren@northstar.example"], company: named() }),
      addContact(workspaceId, {
        name: "Lea",
        emails: ["lea@gmail.com", "lea@northstar.example"],
        company: named("North Star"),
      }),
    ]);
    expect(lea.company).toEqual(ren.company);
    const [company, ...others] = await listCompanies(workspaceId);
    expect(others).toEqual([]);
    expect(company).toMatchObject({ id: ren.company?.id, contactCount: 2 });
  });

  it("opens the first company or contact instead of a second one", async () => {
    const workspaceId = await team();
    const northstar = await addCompany(workspaceId, { website: "https://www.northstar.example/" });
    expect(northstar.domain).toBe("northstar.example");
    const again = newCompany({ name: "Other", website: "http://northstar.example/about" });
    await expect(outcome(sendCompany(sam, workspaceId, again))).resolves.toEqual(
      known("company", northstar),
    );
    const ren = await addContact(workspaceId, { emails: ["ren@northstar.example"] });
    const second = newContact({ name: "R.", emails: ["r@gmail.com", "REN@northstar.example"] });
    await expect(outcome(sendContact(sam, workspaceId, second))).resolves.toEqual(
      known("contact", ren),
    );
    const other = await addContact(workspaceId, { name: "Lea" });
    const taken = { property: "email", from: null, to: "ren@northstar.example" } as const;
    await expect(outcome(changeContact(sam, workspaceId, other.id, taken))).resolves.toEqual(
      known("contact", ren),
    );
    const harbor = await addCompany(workspaceId, { name: "Harbor" });
    const site = { property: "website", from: null, to: "https://northstar.example/" } as const;
    await expect(outcome(changeCompany(sam, workspaceId, harbor.id, site))).resolves.toEqual(
      known("company", northstar),
    );
    await expect(readCompany(workspaceId, harbor.id)).resolves.toMatchObject({ website: null });

    await trashCompany(workspaceId, northstar.id);
    await trashContact(workspaceId, ren.id);
    await expect(outcome(sendCompany(sam, workspaceId, again))).resolves.toEqual(
      known("company", northstar, true),
    );
    await expect(outcome(sendContact(sam, workspaceId, second))).resolves.toEqual(
      known("contact", ren, true),
    );
    const newcomer = newContact({ emails: ["kai@northstar.example"], company: named() });
    await expect(outcome(sendContact(sam, workspaceId, newcomer))).resolves.toEqual(
      known("company", northstar, true),
    );
  });

  it("makes no company of an address at a mail provider, and lets two companies have one", async () => {
    const workspaceId = await team();
    for (const name of ["Ren", "Lea"]) {
      const { company } = await addContact(workspaceId, {
        name,
        emails: [`${name}@gmail.com`],
        company: named(name),
      });
      expect(company?.name).toBe(name);
    }
    const page = "https://www.linkedin.com/company/";
    for (const name of ["One", "Two"]) {
      await expect(addCompany(workspaceId, { name, website: page + name })).resolves.toMatchObject({
        domain: null,
      });
    }
    expect((await listCompanies(workspaceId)).map(({ domain }) => domain)).toEqual(
      Array.from({ length: 4 }, () => null),
    );
  });

  it("gives a domain and an address back 30 days after they went to Trash", async () => {
    const [website, email] = ["https://northstar.example/", "ren@northstar.example"];
    const again = [
      (workspaceId: string) => addCompany(workspaceId, { website }),
      (workspaceId: string) => addContact(workspaceId, { emails: [email] }),
    ];
    // Either request purges both, so each needs a workspace in which it comes first.
    for (const add of again) {
      const workspaceId = await team();
      const { id } = await addCompany(workspaceId, { website });
      await addContact(workspaceId, { company: at(id), emails: [email] });
      await trashCompany(workspaceId, id);
      const data = { trashedAt: new Date(Date.now() - 30.01 * DAY) };
      await unrestricted(async (tx) => {
        await tx.company.updateMany({ where: { workspaceId }, data });
        await tx.contact.updateMany({ where: { workspaceId }, data });
      });
      await expect(add(workspaceId)).resolves.toMatchObject({ activity: [{ kind: "created" }] });
    }
  });
});

describe("the domain of a company", () => {
  it("is that of its website, or else that of the first address nobody else has", async () => {
    const workspaceId = await team();
    await addCompany(workspaceId, { name: "Harbor", website: "https://harbor.example/" });
    const { id } = await addCompany(workspaceId);
    const domain = async () => (await readCompany(workspaceId, id)).domain;
    const { id: ren } = await addContact(workspaceId, {
      company: at(id),
      emails: ["ren@gmail.com", "ren@harbor.example"],
    });
    await expect(domain()).resolves.toBeNull();
    const email = (from: string | null, to: string | null) =>
      changeContact(ana, workspaceId, ren, { property: "email", from, to });
    await email(null, "ren@northstar.example");
    await expect(domain()).resolves.toBe("northstar.example");
    await email("ren@northstar.example", "ren@north.example");
    await expect(domain()).resolves.toBe("northstar.example");

    const [first, second] = ["https://portal.example/", "https://x.com/northstar"];
    const website = (from: string | null, to: string | null) =>
      changeCompany(ana, workspaceId, id, { property: "website", from, to });
    await website(null, first);
    await expect(domain()).resolves.toBe("portal.example");
    await website(first, second);
    await expect(domain()).resolves.toBe("north.example");
    await website(second, null);
    await expect(domain()).resolves.toBe("north.example");
  });
});

const relationship = (to: "customer" | "partner") =>
  ({ property: "relationship", from: "prospect", to }) as const;

describe("changes", () => {
  it("are kept with their old and new value and with who made them", async () => {
    const workspaceId = await team();
    const { id } = await addCompany(workspaceId);
    const ren = await addContact(workspaceId, { company: at(id) });
    const label = await ana.ask(
      endpoints.createLabel,
      { workspaceId },
      { id: randomUUID(), name: "Support" },
    );
    const changes: Array<ChangeCompanyInput> = [
      { property: "name", from: "Northstar", to: "Northstar Labs" },
      { property: "about", from: null, to: "Maps for hikers" },
      { property: "relationship", from: "prospect", to: "customer" },
      { property: "owner", from: null, to: sam.id },
      { property: "mainContact", from: null, to: ren.id },
      { property: "label", labelId: label.id, isOn: true },
    ];
    for (const change of changes) {
      expect((await changeCompany(sam, workspaceId, id, change)).status).toBe(200);
      expect((await changeCompany(ana, workspaceId, id, change)).status).toBe(200);
    }
    const company = await readCompany(workspaceId, id);
    expect(company).toMatchObject({
      name: "Northstar Labs",
      about: "Maps for hikers",
      relationship: "customer",
      owner: { userId: sam.id, name: "Sam" },
      mainContact: { id: ren.id, name: "Ren Ito" },
      labels: [label],
    });
    const by = "Sam";
    expect(said(company.activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "name", by, from: "Northstar", to: "Northstar Labs" },
      { kind: "about", by, from: null, to: "Maps for hikers" },
      { kind: "relationship", by, from: "prospect", to: "customer" },
      { kind: "owner", by, from: null, to: { userId: sam.id, name: "Sam" } },
      { kind: "mainContact", by, from: null, to: { id: ren.id, name: "Ren Ito" } },
      { kind: "label", by, label, added: true },
    ]);
  });

  it("of a contact are kept the same way", async () => {
    const workspaceId = await team();
    const northstar = await addCompany(workspaceId);
    const { id } = await addContact(workspaceId);
    const changes: Array<ChangeContactInput> = [
      { property: "name", from: "Ren Ito", to: "Ren Sato" },
      { property: "role", from: null, to: "Head of Product" },
      { property: "company", from: null, to: northstar.id },
      { property: "phone", from: null, to: "+81 3 5550 0100" },
      { property: "link", from: null, to: "https://example.com/ren" },
      { property: "owner", from: null, to: sam.id },
      { property: "doNotContact", from: false, to: true },
      { property: "email", from: null, to: "ren@gmail.com" },
      { property: "email", from: null, to: "ren@northstar.example" },
      { property: "email", from: "ren@gmail.com", to: "ren@web.de" },
      { property: "email", from: "ren@northstar.example", to: null },
    ];
    for (const change of changes) {
      expect((await changeContact(sam, workspaceId, id, change)).status).toBe(200);
    }
    const contact = await readContact(workspaceId, id);
    expect(contact).toMatchObject({
      name: "Ren Sato",
      role: "Head of Product",
      company: { id: northstar.id, name: "Northstar" },
      emails: ["ren@web.de"],
      phone: "+81 3 5550 0100",
      link: "https://example.com/ren",
      owner: { userId: sam.id, name: "Sam" },
      doNotContact: true,
    });
    const lines = said(contact.activity);
    expect(lines.map(({ kind }) => kind)).toEqual([
      "created",
      ...changes.map(({ property }) => property),
    ]);
    expect(lines[3]).toEqual({
      kind: "company",
      by: "Sam",
      from: null,
      to: { id: northstar.id, name: "Northstar" },
    });
  });

  it("collide only in the same property", async () => {
    const workspaceId = await team();
    const { id } = await addCompany(workspaceId);
    const statuses = (
      await Promise.all([
        changeCompany(ana, workspaceId, id, relationship("customer")),
        changeCompany(sam, workspaceId, id, relationship("partner")),
        changeCompany(sam, workspaceId, id, { property: "about", from: null, to: "Maps" }),
      ])
    ).map(({ status }) => status);
    expect([
      [200, 409, 200],
      [409, 200, 200],
    ]).toContainEqual(statuses);
    const { id: ren } = await addContact(workspaceId, { emails: ["ren@gmail.com"] });
    const email = (from: string, to: string) =>
      outcome(changeContact(ana, workspaceId, ren, { property: "email", from, to }));
    await expect(email("old@gmail.com", "new@gmail.com")).resolves.toEqual(refused);
    expect((await email("old@gmail.com", "ren@gmail.com"))[0]).toBe(200);
  });

  it("take only an owner, a main contact, a company and a label that are there", async () => {
    const workspaceId = await team();
    const stranger = await person("Stranger");
    const { id } = await addCompany(workspaceId);
    const ren = await addContact(workspaceId);
    const wrong: Array<ChangeCompanyInput> = [
      { property: "owner", from: null, to: stranger.id },
      { property: "mainContact", from: null, to: ren.id },
      { property: "label", labelId: randomUUID(), isOn: true },
    ];
    for (const change of wrong) {
      await expect(outcome(changeCompany(ana, workspaceId, id, change))).resolves.toEqual(invalid);
    }
    const nowhere = { property: "company", from: null, to: randomUUID() } as const;
    await expect(outcome(changeContact(ana, workspaceId, ren.id, nowhere))).resolves.toEqual(
      invalid,
    );
    for (const input of [{ ownerId: stranger.id }, { labelIds: [randomUUID()] }]) {
      await expect(outcome(sendCompany(ana, workspaceId, newCompany(input)))).resolves.toEqual(
        invalid,
      );
    }
    for (const input of [{ ownerId: stranger.id }, { company: at(randomUUID()) }]) {
      await expect(outcome(sendContact(ana, workspaceId, newContact(input)))).resolves.toEqual(
        invalid,
      );
    }
    await expect(listCompanies(workspaceId)).resolves.toHaveLength(1);
    await expect(listContacts(workspaceId)).resolves.toHaveLength(1);
  });

  it("end the time as main contact when someone moves to another company", async () => {
    const workspaceId = await team();
    const [old, next] = [await addCompany(workspaceId), await addCompany(workspaceId)];
    const ren = await addContact(workspaceId, { company: at(old.id) });
    const main = { property: "mainContact", from: null, to: ren.id } as const;
    await changeCompany(ana, workspaceId, old.id, main);
    await expect(readContact(workspaceId, ren.id)).resolves.toMatchObject({ isMain: true });
    const move = { property: "company", from: old.id, to: next.id } as const;
    expect((await changeContact(sam, workspaceId, ren.id, move)).status).toBe(200);
    const left = await readCompany(workspaceId, old.id);
    expect(left).toMatchObject({ mainContact: null, contactCount: 0 });
    expect(said(left.activity).at(-1)).toEqual({
      kind: "mainContact",
      by: "Sam",
      from: { id: ren.id, name: "Ren Ito" },
      to: null,
    });
    await expect(readContact(workspaceId, ren.id)).resolves.toMatchObject({ isMain: false });
  });
});

describe("links", () => {
  it("are pages and web addresses, once each, and a hidden page is hidden", async () => {
    const workspaceId = await team();
    const { id } = await addCompany(workspaceId);
    const open = await addPage(ana, workspaceId, { title: "Notes" });
    const hidden = await addPage(ana, workspaceId, {
      title: "Prices",
      access: { kind: "selected", readerIds: [ana.id], roleIds: [] },
    });
    const link = (editor: Person, to: Extract<ChangeCompanyInput, { property: "link" }>["to"]) =>
      changeCompany(editor, workspaceId, id, { property: "link", to });
    const board = { kind: "web", url: "https://example.com/board", title: "Board" } as const;
    for (const to of [
      board,
      board,
      { kind: "page", pageId: open.id } as const,
      { kind: "page", pageId: hidden.id } as const,
    ]) {
      expect((await link(ana, to)).status).toBe(200);
    }
    await expect(outcome(link(sam, { kind: "page", pageId: hidden.id }))).resolves.toEqual(invalid);
    await expect(outcome(link(sam, { ...board, title: "Other" }))).resolves.toEqual(refused);
    const titles = async (reader: Person) =>
      (await readCompany(workspaceId, id, reader)).links.map(({ title }) => title);
    await expect(titles(ana)).resolves.toEqual(["Board", "Notes", "Prices"]);
    await expect(titles(sam)).resolves.toEqual(["Board", "Notes"]);
    await expect(
      sam.ask(endpoints.page, { workspaceId, pageId: open.id }, null),
    ).resolves.toMatchObject({ companies: [{ id, name: "Northstar" }] });

    const [first] = (await readCompany(workspaceId, id)).links;
    const unlink = { property: "unlink", id: first?.id ?? "" } as const;
    expect((await changeCompany(sam, workspaceId, id, unlink)).status).toBe(200);
    expect((await changeCompany(ana, workspaceId, id, unlink)).status).toBe(200);
    await expect(titles(ana)).resolves.toEqual(["Notes", "Prices"]);
  });
});

describe("Trash", () => {
  it("takes along the contacts of a company, and brings back exactly those", async () => {
    const workspaceId = await team();
    const { id } = await addCompany(workspaceId);
    const add = (name: string) => addContact(workspaceId, { name, company: at(id) });
    const [ren, lea, kai] = [await add("Ren"), await add("Lea"), await add("Kai")];
    const main = { property: "mainContact", from: null, to: ren.id } as const;
    await changeCompany(ana, workspaceId, id, main);
    const other = await addContact(workspaceId, { name: "Other" });
    await trashContact(workspaceId, lea.id);
    await trashCompany(workspaceId, id);
    await trashCompany(workspaceId, id);
    const company = { id, name: "Northstar" };
    const inTrash = await listTrash(workspaceId);
    expect(inTrash).toHaveLength(4);
    expect(inTrash).toEqual(
      expect.arrayContaining([
        { kind: "company", ...company, withCompany: null, daysLeft: 30 },
        { kind: "contact", id: ren.id, name: "Ren", withCompany: company, daysLeft: 30 },
        { kind: "contact", id: kai.id, name: "Kai", withCompany: company, daysLeft: 30 },
        { kind: "contact", id: lea.id, name: "Lea", withCompany: null, daysLeft: 30 },
      ]),
    );
    expect((await listContacts(workspaceId)).map((contact) => contact.id)).toEqual([other.id]);
    await expect(
      outcome(ana.call(endpoints.company, { workspaceId, companyId: id }, null)),
    ).resolves.toEqual(missing);

    // Someone who is needed at once comes back alone, and shows no company until it is back.
    const contact = { workspaceId, contactId: kai.id };
    await expect(ana.ask(endpoints.restoreContact, contact, null)).resolves.toMatchObject({
      company: null,
    });
    const target = { workspaceId, companyId: id };
    const restored = await sam.ask(endpoints.restoreCompany, target, null);
    expect(restored.contacts.map(({ name }) => name)).toEqual(["Kai", "Ren"]);
    expect(restored.mainContact).toEqual({ id: ren.id, name: "Ren" });
    await sam.ask(endpoints.restoreCompany, target, null);
    expect((await listTrash(workspaceId)).map(({ name }) => name)).toEqual(["Lea"]);
    expect(said((await readContact(workspaceId, ren.id)).activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "trashed", by: "Ana" },
      { kind: "restored", by: "Sam" },
    ]);
  });

  it("refuses to use an ID again that is there", async () => {
    const workspaceId = await team();
    const [company, contact] = [newCompany(), newContact()];
    await sendCompany(ana, workspaceId, company);
    await sendContact(ana, workspaceId, contact);
    await trashCompany(workspaceId, company.id);
    await trashContact(workspaceId, contact.id);
    const taken = problem(409, "already_created");
    await expect(outcome(sendCompany(ana, workspaceId, company))).resolves.toEqual(taken);
    await expect(outcome(sendContact(ana, workspaceId, contact))).resolves.toEqual(taken);
  });
});

describe("Delete now", () => {
  it("leaves nothing of a contact, also not in the history of the company", async () => {
    const workspaceId = await team();
    const { id } = await addCompany(workspaceId);
    const secret = `Ren${randomUUID()}`;
    const ren = await addContact(workspaceId, {
      name: secret,
      company: at(id),
      emails: [`${secret}@northstar.example`],
      phone: secret,
      link: `https://example.com/${secret}`,
    });
    const main = { property: "mainContact", from: null, to: ren.id } as const;
    await changeCompany(ana, workspaceId, id, main);
    const rename = { property: "name", from: secret, to: `${secret} Sato` } as const;
    await changeContact(ana, workspaceId, ren.id, rename);

    const target = { workspaceId, contactId: ren.id };
    await sam.ask(endpoints.deleteContact, target, null);
    await sam.ask(endpoints.deleteContact, target, null);
    await expect(outcome(ana.call(endpoints.contact, target, null))).resolves.toEqual(missing);
    const company = await readCompany(workspaceId, id);
    expect(company).toMatchObject({ mainContact: null, contactCount: 0 });
    expect(said(company.activity).at(-1)).toEqual({
      kind: "mainContact",
      by: "Ana",
      from: null,
      to: { id: ren.id, name: null },
    });
    const left = await unrestricted(async (tx) =>
      JSON.stringify([
        await tx.company.findMany({ where: { workspaceId } }),
        await tx.contact.findMany({ where: { workspaceId } }),
        await tx.contactEmail.findMany({ where: { workspaceId } }),
        await tx.workEvent.findMany({ where: { workspaceId } }),
      ]),
    );
    expect(left.toLowerCase()).not.toContain(secret.toLowerCase());
  });

  it("also takes one that is in Trash", async () => {
    const workspaceId = await team();
    const { id } = await addContact(workspaceId, { emails: ["ren@gmail.com"] });
    await trashContact(workspaceId, id);
    await ana.ask(endpoints.deleteContact, { workspaceId, contactId: id }, null);
    await expect(listTrash(workspaceId)).resolves.toEqual([]);
    await expect(addContact(workspaceId, { emails: ["ren@gmail.com"] })).resolves.toBeDefined();
  });
});

describe("the team", () => {
  it("leaves companies and contacts without an owner when that one goes", async () => {
    const workspaceId = await team();
    const mine = { ownerId: sam.id };
    const [first, trashed] = [
      await addCompany(workspaceId, mine),
      await addCompany(workspaceId, { ...mine, name: "Harbor" }),
    ];
    const kept = await addCompany(workspaceId, { name: "Kept", ownerId: ana.id });
    const ren = await addContact(workspaceId, mine);
    await trashCompany(workspaceId, trashed.id);
    await ana.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    await ana.ask(endpoints.restoreCompany, { workspaceId, companyId: trashed.id }, null);
    const left = { kind: "owner_left", by: "Ana", who: { userId: sam.id, name: "Sam" } };
    for (const id of [first.id, trashed.id]) {
      const { owner, activity } = await readCompany(workspaceId, id);
      expect(owner).toBeNull();
      expect(said(activity)).toContainEqual(left);
    }
    const contact = await readContact(workspaceId, ren.id);
    expect(contact.owner).toBeNull();
    expect(said(contact.activity)).toContainEqual(left);
    expect((await readCompany(workspaceId, kept.id)).owner?.name).toBe("Ana");
  });

  it("takes a deleted label off companies, which say so", async () => {
    const workspaceId = await team();
    const label = { id: randomUUID(), name: "Support" };
    await ana.ask(endpoints.createLabel, { workspaceId }, label);
    await expect(ana.ask(endpoints.labels, { workspaceId }, null)).resolves.toEqual([label]);
    const { id } = await addCompany(workspaceId, { labelIds: [label.id, label.id] });
    await sam.ask(endpoints.deleteLabel, { workspaceId, labelId: label.id }, null);
    const { labels, activity } = await readCompany(workspaceId, id);
    expect(labels).toEqual([]);
    expect(said(activity).at(-1)).toEqual({ kind: "label", by: "Sam", label, added: false });
  });

  it("says nothing about its customers to another workspace", async () => {
    const [workspaceId, other] = [await team(), await found(sam)];
    const { id } = await addCompany(workspaceId, { website: "https://northstar.example/" });
    const ren = await addContact(workspaceId, { emails: ["ren@northstar.example"] });
    const elsewhere = { workspaceId: other, companyId: id };
    const contactElsewhere = { workspaceId: other, contactId: ren.id };
    const stranger = await person("Stranger");
    for (const answer of [
      sam.call(endpoints.company, elsewhere, null),
      sam.call(endpoints.changeCompany, elsewhere, {
        property: "about",
        from: null,
        to: "Taken",
      }),
      sam.call(endpoints.trashCompany, elsewhere, null),
      sam.call(endpoints.restoreCompany, elsewhere, null),
      sam.call(endpoints.contact, contactElsewhere, null),
      sam.call(endpoints.trashContact, contactElsewhere, null),
      stranger.call(endpoints.companies, { workspaceId }, null),
      stranger.call(endpoints.contacts, { workspaceId }, null),
      stranger.call(endpoints.trashedCustomers, { workspaceId }, null),
      stranger.call(endpoints.labels, { workspaceId }, null),
      stranger.call(endpoints.deleteContact, { workspaceId, contactId: ren.id }, null),
    ]) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
    await sam.ask(endpoints.deleteContact, contactElsewhere, null);
    // The domain and the address are free there, and nobody hears that they are used elsewhere.
    const again = newContact({ emails: ren.emails, company: named("Mine") });
    await expect(sam.ask(endpoints.createContact, { workspaceId: other }, again)).resolves.toEqual(
      expect.objectContaining({ company: expect.objectContaining({ name: "Mine" }) }),
    );
    await expect(readContact(workspaceId, ren.id)).resolves.toMatchObject({ name: "Ren Ito" });
  });
});
