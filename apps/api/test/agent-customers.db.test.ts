import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type {
  CreateCompanyInput,
  CreateContactInput,
  CreateProjectInput,
  Company,
  Contact,
} from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, cards, jay, onlyCard, owner, team } from "./cards.ts";
import { addIssue, addPage, join, person, read, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
type Kind = "company" | "contact";
const find = (kind: Kind, input: object = {}): Call => ({
  name: "find_customers",
  input: { kind, ...input },
});
const open = (kind: Kind, id: string): Call => ({ name: "read_customer", input: { kind, id } });
const create = (kind: Kind, input: object): Call => ({
  name: "create_customer",
  input: { kind, ...input },
});
const change = (kind: Kind, id: string, to: object): Call => ({
  name: "change_customer",
  input: { kind, id, change: to },
});
const trash = (kind: string, id: string): Call => ({ name: "move_to_trash", input: { kind, id } });
const restore = (kind: string, id: string): Call => ({ name: "restore", input: { kind, id } });

const addCompany = (workspaceId: string, input: Partial<CreateCompanyInput> = {}) =>
  owner.ask(
    api.companies.create,
    { workspaceId },
    {
      id: randomUUID(),
      name: "Northstar",
      website: null,
      about: null,
      relationship: "prospect",
      ownerId: null,
      labelIds: [],
      ...input,
    },
  );
const addContact = (workspaceId: string, input: Partial<CreateContactInput> = {}) =>
  owner.ask(
    api.contacts.create,
    { workspaceId },
    {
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
    },
  );
const addProject = (workspaceId: string, input: Partial<CreateProjectInput> = {}) =>
  owner.ask(
    api.projects.create,
    { workspaceId },
    {
      id: randomUUID(),
      name: "App",
      summary: null,
      leadId: null,
      status: "backlog",
      startOn: null,
      targetOn: null,
      companyId: null,
      ...input,
    },
  );
const at = (id: string) => ({ kind: "known", id }) as const;
const companyNow = (workspaceId: string, companyId: string): Promise<Company> =>
  owner.ask(api.companies.read, { workspaceId, companyId }, null);
const contactNow = (workspaceId: string, contactId: string): Promise<Contact> =>
  owner.ask(api.contacts.read, { workspaceId, contactId }, null);
const companies = (workspaceId: string) => owner.ask(api.companies.list, { workspaceId }, null);
const contacts = (workspaceId: string) => owner.ask(api.contacts.list, { workspaceId }, null);
const contentOf = (workspaceId: string, requestId: string) =>
  jay.ask(api.requests.readContent, { workspaceId, requestId }, null);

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

describe.concurrent("tools for customers", () => {
  it("find companies and contacts by words, by an address and by the filters of people", async () => {
    const { workspaceId, start } = await desk();
    const label = { id: randomUUID(), name: "Support" };
    await owner.ask(api.labels.create, { workspaceId }, label);
    const northstar = await addCompany(workspaceId, {
      website: "https://northstar.example/",
      relationship: "customer",
      ownerId: jay.id,
      labelIds: [label.id],
    });
    await addCompany(workspaceId, { name: "Harbor" });
    await addContact(workspaceId, {
      company: at(northstar.id),
      role: "Head of Product",
      emails: ["ren@northstar.example"],
    });
    await addContact(workspaceId, { name: "Lea", doNotContact: true });
    const target = await start(
      find("company"),
      find("company", { words: "new.person@northstar.example" }),
      find("company", { relationship: ["prospect"], owner: ["none"] }),
      find("company", { owner: ["jay"], label: ["support"] }),
      find("company", { words: "zebra" }),
      find("contact", { words: "REN@northstar.example" }),
      find("contact", { doNotContact: true }),
      find("contact", { label: ["Support"] }),
      find("company", { doNotContact: true }),
      find("company", { owner: ["Zoe"] }),
      find("company", { owner: ["me"] }),
    );
    const line = "- **Northstar** · Customer · northstar.example";
    const ren = "- **Ren Ito** · Head of Product · Northstar · ren@northstar.example";
    await expect(results(target)).resolves.toEqual([
      `- **Harbor** · Prospect\n${line}`,
      line,
      "- **Harbor** · Prospect",
      line,
      "It found none.",
      ren,
      "- **Lea** · Do not contact",
      "Only companies have relationship and label. Leave them out, or look for companies.",
      "Only contacts have doNotContact. Leave it out, or look for contacts.",
      "There is no person called “Zoe”. The people are Mira and Jay.",
      "Several people can write in this thread, so “me” is nobody. Give a name.",
    ]);
    const { events } = await read(owner, target);
    const lookups = events.flatMap((it) => (it.kind === "step" ? it.lookups : []));
    expect(lookups[3]).toEqual({
      kind: "customers",
      of: "company",
      query: null,
      filter: ["jay", "support"],
      found: 1,
    });
  });

  it("read a company with its contacts and links, without a page the agent cannot open", async () => {
    const { workspaceId, run } = await desk();
    const { id } = await addCompany(workspaceId, { about: "Maps for hikers", ownerId: jay.id });
    const ren = await addContact(workspaceId, { company: at(id), phone: "+81 3 5550 0100" });
    const [notes, prices] = [
      await addPage(owner, workspaceId, { title: "Notes" }),
      await addPage(owner, workspaceId, {
        title: "Prices",
        access: { kind: "selected", readerIds: [], roleIds: [] },
      }),
    ];
    for (const page of [notes, prices]) {
      await owner.ask(
        api.companies.change,
        { workspaceId, companyId: id },
        { property: "link", to: { kind: "page", pageId: page.id } },
      );
    }
    const said = await run(
      open("company", id),
      open("contact", ren.id),
      open("company", ren.id),
      change("company", id, { property: "page", pageId: prices.id }),
      { name: "read_page", input: { pageId: notes.id } },
    );
    expect(said[0]).toContain(
      `**Northstar** · Prospect\n\nMaps for hikers · Jay\n\n- **Ren Ito** · Northstar\n- <page:${notes.id}>`,
    );
    expect(said[1]).toContain("**Ren Ito** · Northstar\n\n+81 3 5550 0100");
    expect(said).toContain(
      `There is no company with the ID “${ren.id}”. It may be in Trash. Look with find_customers.`,
    );
    expect(said).toContain("There is no page with this ID. Nothing was saved.");
  });

  it("create a contact with the company of its address, under the name of the agent", async () => {
    const { workspaceId, run } = await desk();
    const said = await run(
      create("contact", { name: "Ren Ito", emails: ["ren@blue-harbor.example"], owner: "Jay" }),
      create("contact", { name: "Lea", emails: ["lea@blue-harbor.example"] }),
      create("contact", { name: "Kai", emails: ["kai@blue-harbor.example"], company: null }),
      create("contact", { name: "Mio", emails: ["mio@gmail.com"] }),
      create("contact", { name: "R.", emails: ["REN@blue-harbor.example"] }),
      create("contact", { name: "Wrong", emails: ["nobody"] }),
      create("contact", { name: "Wrong", website: "https://example.com" }),
      create("contact", { name: "Wrong", company: randomUUID() }),
    );
    const all = await contacts(workspaceId);
    const ren = all.find(({ name }) => name === "Ren Ito")!;
    expect(all.map(({ name, company }) => [name, company?.name ?? null])).toEqual([
      ["Kai", null],
      ["Lea", "Blue Harbor"],
      ["Mio", null],
      ["Ren Ito", "Blue Harbor"],
    ]);
    expect(said.slice(0, 5)).toEqual([
      "Created the contact “Ren Ito” at the new company “Blue Harbor”.",
      "Created the contact “Lea” at “Blue Harbor”.",
      "Created the contact “Kai”.",
      "Created the contact “Mio”.",
      `The contact “Ren Ito” (${ren.id}) has this email address already. Use that one. Nothing was saved.`,
    ]);
    expect(said.slice(5).every((it) => it.endsWith("Nothing was saved."))).toBe(true);
    const { owner: whose, activity } = await contactNow(workspaceId, ren.id);
    expect(whose?.name).toBe("Jay");
    expect(activity).toMatchObject([{ kind: "created", by: { name: "Research", face: "📊" } }]);
  });

  it("create a company once for a domain, and say when that one is in Trash", async () => {
    const { workspaceId, run } = await desk();
    const input = {
      name: "Northstar",
      website: "https://northstar.example",
      relationship: "customer",
    };
    const [first, second] = await run(create("company", input), create("company", input));
    const [company] = await companies(workspaceId);
    expect(company).toMatchObject({ relationship: "customer", domain: "northstar.example" });
    expect(first).toBe("Created the company “Northstar”.");
    const known = `The company “Northstar” (${company!.id}) has this domain already.`;
    expect(second).toBe(`${known} Use that one. Nothing was saved.`);
    await owner.ask(api.companies.trash, { workspaceId, companyId: company!.id }, null);
    await expect(run(create("company", input))).resolves.toEqual([
      `${known} It is in Trash. Bring it back with restore instead. Nothing was saved.`,
    ]);
  });

  it("change every property that a person can change", async () => {
    const { workspaceId, run } = await desk();
    const { id } = await addCompany(workspaceId);
    const ren = await addContact(workspaceId, { emails: ["ren@gmail.com"] });
    const company = (to: object) => change("company", id, to);
    const contact = (to: object) => change("contact", ren.id, to);
    const said = await run(
      { name: "create_label", input: { name: "Support" } },
      { name: "create_label", input: { name: "support" } },
      contact({ property: "company", to: id }),
      contact({ property: "role", to: "Head of Product" }),
      contact({ property: "phone", to: "+81 3 5550 0100" }),
      contact({ property: "link", to: "https://example.com/ren" }),
      contact({ property: "owner", to: "Jay" }),
      contact({ property: "doNotContact", to: true }),
      contact({ property: "email", to: "ren@northstar.example" }),
      contact({ property: "email", from: "ren@gmail.com" }),
      contact({ property: "email", from: "ren@gmail.com", to: "r@gmail.com" }),
      company({ property: "name", to: "Northstar Labs" }),
      company({ property: "website", to: "https://portal.example" }),
      company({ property: "about", to: "Maps" }),
      company({ property: "relationship", to: "customer" }),
      company({ property: "owner", to: "Mira" }),
      company({ property: "mainContact", to: ren.id }),
      company({ property: "label", name: "support", isOn: true }),
      company({ property: "web", url: "https://example.com/board", title: "Board" }),
      company({ property: "about", to: "Maps" }),
      company({ property: "role", to: "Maps" }),
      contact({ property: "about", to: "Maps" }),
    );
    expect(said).toEqual([
      "Created the label “Support”.",
      "There is a label called “support” already. Nothing was saved.",
      "Changed the contact “Ren Ito”: company None → Northstar.",
      "Changed the contact “Ren Ito”: role None → Head of Product.",
      "Changed the contact “Ren Ito”: phone None → +81 3 5550 0100.",
      "Changed the contact “Ren Ito”: link None → https://example.com/ren.",
      "Changed the contact “Ren Ito”: owner None → Jay.",
      "Changed the contact “Ren Ito”: do not contact No → Yes.",
      "Changed the contact “Ren Ito”: email None → ren@northstar.example.",
      "Changed the contact “Ren Ito”: email ren@gmail.com → None.",
      "This contact has no such address. Read the contact again. Nothing was saved.",
      "Changed the company “Northstar”: name Northstar → Northstar Labs.",
      "Changed the company “Northstar Labs”: website None → https://portal.example/, domain northstar.example → portal.example.",
      "Changed the company “Northstar Labs”: about None → Maps.",
      "Changed the company “Northstar Labs”: relationship Prospect → Customer.",
      "Changed the company “Northstar Labs”: owner None → Mira.",
      "Changed the company “Northstar Labs”: main contact None → Ren Ito.",
      "Changed the company “Northstar Labs”: adds the label Support.",
      "Changed the company “Northstar Labs”: link Board, https://example.com/board.",
      "“Northstar Labs” is already so. Nothing was changed.",
      "Only a contact has a role, a company, addresses, a phone number and a link. A company has a website, pages and web addresses. Nothing was saved.",
      "Only a company has a website, a line about it, a relationship, a main contact, labels, pages and web addresses. Nothing was saved.",
    ]);
    const now = await companyNow(workspaceId, id);
    expect(now).toMatchObject({
      name: "Northstar Labs",
      relationship: "customer",
      owner: { name: "Mira" },
      mainContact: { id: ren.id },
      labels: [{ name: "Support" }],
      contacts: [{ emails: ["ren@northstar.example"], doNotContact: true, owner: { name: "Jay" } }],
      links: [{ title: "Board" }],
    });
    const [label, removed, moved] = await run(
      company({ property: "label", name: "Support", isOn: false }),
      company({ property: "unlink", id: now.links[0]!.id }),
      contact({ property: "company", to: null }),
    );
    expect([label, removed, moved]).toEqual([
      "Changed the company “Northstar Labs”: removes the label Support.",
      "Changed the company “Northstar Labs”: no longer linked Board, https://example.com/board.",
      "Changed the contact “Ren Ito”: company Northstar Labs → None, no longer the main contact of Northstar Labs.",
    ]);
  });

  it("show a card under Ask, and save nothing when someone added the company since", async () => {
    const { workspaceId, agentId, setRule, start } = await desk();
    await setRule("ask", "on", agentId, "create_customer");
    const asked = await start(
      create("contact", { name: "Ren Ito", emails: ["ren@northstar.example"] }),
    );
    const card = await onlyCard(asked);
    expect(card.title).toBe("Create the contact “Ren Ito”");
    await expect(contentOf(workspaceId, card.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "New company", value: "Northstar" },
        { name: "Email", value: "ren@northstar.example" },
        { name: "Owner", value: "No owner" },
        { name: "Readers", value: "Everyone in the workspace" },
      ],
    });
    await addCompany(workspaceId, { website: "https://northstar.example/" });
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(contacts(workspaceId)).resolves.toEqual([]);
  });

  it("save nothing when another company of the same name has the domain by then", async () => {
    const { workspaceId, agentId, setRule, start } = await desk();
    await setRule("ask", "on", agentId, "create_customer");
    const website = "https://northstar.example/";
    const { id } = await addCompany(workspaceId, { website });
    const asked = await start(
      create("contact", { name: "Ren Ito", emails: ["ren@northstar.example"] }),
    );
    const card = await onlyCard(asked);
    await owner.ask(
      api.companies.change,
      { workspaceId, companyId: id },
      { property: "website", from: website, to: null },
    );
    await addCompany(workspaceId, { website });
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(contacts(workspaceId)).resolves.toEqual([]);
  });

  it("save nothing when the one on the card was merged into another of the same name", async () => {
    const { workspaceId, agentId, setRule, start } = await desk();
    await setRule("ask", "on", agentId, "change_customer");
    const [company, otherCompany] = [await addCompany(workspaceId), await addCompany(workspaceId)];
    const [contact, otherContact] = [await addContact(workspaceId), await addContact(workspaceId)];
    const open = await Promise.all(
      [
        change("company", company.id, { property: "about", to: "Bicycles" }),
        change("contact", contact.id, { property: "role", to: "Head of Product" }),
      ].map(async (tool) => {
        const target = await start(tool);
        return { target, card: await onlyCard(target) };
      }),
    );
    const both = { workspaceId, companyId: otherCompany.id, otherId: company.id };
    const { state } = await owner.ask(api.companies.previewMerge, both, null);
    await owner.ask(api.companies.merge, both, { take: [], state });
    const people = { workspaceId, contactId: otherContact.id, otherId: contact.id };
    const { state: now } = await owner.ask(api.contacts.previewMerge, people, null);
    await owner.ask(api.contacts.merge, people, { take: [], state: now });
    for (const { target, card } of open) {
      await allow(owner, target, card);
      await untilRun(owner, target, "complete");
    }
    await expect(companyNow(workspaceId, otherCompany.id)).resolves.toMatchObject({ about: null });
    await expect(contactNow(workspaceId, otherContact.id)).resolves.toMatchObject({ role: null });
  });
});

describe.concurrent("Trash", () => {
  it("takes a company and an issue only after someone allows it, and gives both back", async () => {
    const { workspaceId, start } = await desk();
    const { id } = await addCompany(workspaceId);
    for (const name of ["Ren", "Lea"]) {
      await addContact(workspaceId, { name, company: at(id) });
    }
    const { number } = await addIssue(owner, workspaceId, { title: "Invoice" });
    const { issuePrefix } = await owner.ask(api.issues.list, { workspaceId }, { since: null });
    const key = `${issuePrefix}-${number}`;
    const moving = await start(trash("issue", key), trash("company", id));
    const [issue, company] = await cards(moving, 2);
    expect([issue!.title, company!.title]).toEqual([
      `Move the issue ${key} “Invoice” to Trash`,
      "Move the company “Northstar” to Trash",
    ]);
    const forAMonth = { name: "In Trash", value: "30 days. Anyone can restore it there." };
    await expect(contentOf(workspaceId, issue!.id)).resolves.toEqual({
      kind: "fields",
      fields: [forAMonth],
    });
    await expect(contentOf(workspaceId, company!.id)).resolves.toEqual({
      kind: "fields",
      fields: [{ name: "Goes along", value: "Lea and Ren" }, forAMonth],
    });
    await expect(companies(workspaceId)).resolves.toHaveLength(1);
    await expect(owner.ask(api.issues.listTrash, { workspaceId }, null)).resolves.toEqual([]);

    for (const card of [issue!, company!]) {
      await allow(owner, moving, card);
      await untilRun(owner, moving, "complete");
    }
    await expect(companies(workspaceId)).resolves.toEqual([]);
    await expect(contacts(workspaceId)).resolves.toEqual([]);
    await expect(owner.ask(api.issues.listTrash, { workspaceId }, null)).resolves.toMatchObject([
      { number },
    ]);

    const back = await start(restore("company", id), restore("issue", key));
    for (const card of await cards(back, 2)) {
      await allow(owner, back, card);
      await untilRun(owner, back, "complete");
    }
    const { contacts: here, activity } = await companyNow(workspaceId, id);
    expect(here.map(({ name }) => name)).toEqual(["Lea", "Ren"]);
    expect(activity.map(({ kind, by }) => [kind, by.name])).toEqual([
      ["created", "Mira"],
      ["trashed", "Research"],
      ["restored", "Research"],
    ]);
    await expect(owner.ask(api.issues.listTrash, { workspaceId }, null)).resolves.toEqual([]);
  });

  it("does nothing when the company has another contact by then, also one of the same name", async () => {
    const { workspaceId, start } = await desk();
    const { id } = await addCompany(workspaceId);
    const first = await addContact(workspaceId, { company: at(id) });
    const moving = await start(trash("company", id));
    const card = await onlyCard(moving);
    await owner.ask(api.contacts.delete, { workspaceId, contactId: first.id }, null);
    await addContact(workspaceId, { company: at(id) });
    await allow(owner, moving, card);
    await untilRun(owner, moving, "complete");
    await expect(companies(workspaceId)).resolves.toHaveLength(1);
  });

  it("takes a contact, a project and an objective too, and says what is there", async () => {
    const { workspaceId, agentId, setRule, run } = await desk();
    for (const tool of ["move_to_trash", "restore"]) {
      await setRule("on", "ask", agentId, tool);
    }
    const ren = await addContact(workspaceId);
    const app = await addProject(workspaceId);
    const goal = randomUUID();
    await owner.ask(
      api.objectives.create,
      { workspaceId },
      {
        id: goal,
        name: "Ten teams",
        summary: null,
        leadId: null,
        status: "in_progress",
        startOn: null,
        targetOn: null,
      },
    );
    const items = [
      ["contact", ren.id, "Ren Ito"],
      ["project", app.id, "App"],
      ["objective", goal, "Ten teams"],
    ] as const;
    await expect(
      run(...items.map(([kind, id]) => trash(kind, id)), trash("project", goal)),
    ).resolves.toEqual([
      ...items.map(([kind, , name]) => `Moved the ${kind} “${name}” to Trash.`),
      `There is no project “${goal}”. Look with find_projects. Nothing was changed.`,
    ]);
    await expect(
      run(
        restore("contact", "Ren"),
        restore("company", "Ren"),
        trash("contact", ren.id),
        ...items.map(([kind, id]) => restore(kind, id)),
        restore("contact", ren.id),
      ),
    ).resolves.toEqual([
      `There is no contact “Ren” in Trash. In Trash are Ren Ito (${ren.id}). Nothing was changed.`,
      "There is no company “Ren” in Trash. No company is there. Nothing was changed.",
      "This contact is in Trash already. Nothing was changed.",
      ...items.map(([kind, , name]) => `Restored the ${kind} “${name}”.`),
      "This contact is not in Trash. Nothing was changed.",
    ]);
  });

  it("asks a member who joined later too, because the rule is that of the agent", async () => {
    const { workspaceId, ask } = await team();
    const kim = await person("Kim");
    await join(owner, workspaceId, kim);
    const { id } = await addContact(workspaceId);
    const target = await ask(calls(trash("contact", id)), undefined, kim);
    await onlyCard(target, kim);
    await expect(contacts(workspaceId)).resolves.toHaveLength(1);
  });
});
