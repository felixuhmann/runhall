import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { CreateCompanyInput } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, cards, jay, onlyCard, owner, team, untilSaid } from "./cards.ts";
import { read, untilRun } from "./harness.ts";
import type { Person, Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const FILE = "Trade fair.csv";
const HEADER = "Name,E-Mail,Company,Position,Badge";
const importing = (what: "look" | "import", more: object = {}): Call => ({
  name: "import_customers",
  input: { action: { what, file: FILE, kind: "contact", ...more } },
});
const undoing = (importId: string): Call => ({
  name: "import_customers",
  input: { action: { what: "undo", importId } },
});
const merging = (input: object): Call => ({ name: "merge_customers", input });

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
const changes = async (target: Target) =>
  (await read(owner, target)).events.flatMap((it) =>
    it.kind === "result" && it.change ? [it.change] : [],
  );

async function desk() {
  const { workspaceId, agentId, setRule } = await team();
  /** Sends the file along with what the agent has to do. */
  const start = async (rows: Array<string>, tools: Array<Call>, who: Person = owner) => {
    const { id } = await who.upload(workspaceId, FILE, [HEADER, ...rows].join("\n"));
    const target = { workspaceId, conversationId: randomUUID() };
    await who.ask(api.conversations.ask, target, {
      agentId,
      shared: true,
      question: calls(...tools),
      files: [id],
      skills: [],
    });
    return target;
  };
  const run = async (rows: Array<string>, tools: Array<Call>, who: Person = owner) => {
    const target = await start(rows, tools, who);
    await untilRun(who, target, "complete");
    return results(target);
  };
  const addCompany = (name: string, input: Partial<CreateCompanyInput> = {}) =>
    owner.ask(
      api.companies.create,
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
  const names = async () => ({
    companies: (await owner.ask(api.companies.list, { workspaceId }, null)).map(({ name }) => name),
    contacts: (await owner.ask(api.contacts.list, { workspaceId }, null)).map(({ name }) => name),
  });
  const contentOf = (requestId: string) =>
    jay.ask(api.requests.readContent, { workspaceId, requestId }, null);
  return {
    workspaceId,
    setRule: (tool: string, rule: "on" | "off" = "on") => setRule(rule, "ask", agentId, tool),
    askFirst: (tool: string) => setRule("ask", "on", agentId, tool),
    addField: (name: string) =>
      owner.ask(
        api.salesFields.changeSettings,
        { workspaceId },
        { change: "addField", id: randomUUID(), kind: "contact", name, type: "text", choices: [] },
      ),
    fields: () => owner.ask(api.salesFields.list, { workspaceId }, null),
    start,
    run,
    addCompany,
    names,
    contentOf,
  };
}

const ROWS = [
  "Ren Ito,ren@kestrel.example,Kestrel,Buyer,12",
  "Ada Bo,ada@kestrel.example,Kestrel Health,Head,14",
  ",,,,",
];

describe.concurrent("an agent that imports a file", () => {
  it("looks first, asks with everything that it does, and takes it back", async () => {
    const { workspaceId, start, names, contentOf } = await desk();
    const looked = await start(ROWS, [importing("look")]);
    await cards(looked, 0);
    const [seen] = await results(looked);
    expect(seen).toContain(
      "Looked at Trade fair.csv: 3 rows, 2 contacts to add, 0 here already, 1 left out. Nothing was imported.",
    );
    expect(seen).toContain("E-Mail → Email");
    expect(seen).toContain("- Badge: such as “12”, fits a new field of text, number, choice");
    await expect(changes(looked)).resolves.toMatchObject([
      { kind: "salesImport", importId: null, text: expect.stringMatching(/^Looked at .*\.$/u) },
    ]);
    await expect(names()).resolves.toEqual({ companies: [], contacts: [] });

    const target = await start(ROWS, [
      importing("import", { columns: [{ column: "badge", newField: "number" }] }),
    ]);
    const card = await onlyCard(target);
    expect(card.title).toBe("Import 2 contacts from “Trade fair.csv”");
    await expect(contentOf(card.id)).resolves.toMatchObject({
      kind: "fields",
      fields: [
        { name: "New", value: "2 contacts at 1 company, 1 of them new" },
        { name: "Left out", value: "Empty: 1 (row 4)" },
        {
          name: "Columns",
          value:
            "Name → Name\nE-Mail → Email\nCompany → Company\nPosition → Role\nBadge → a new field, number",
        },
        { name: "New fields of contacts", value: "Badge: Number" },
        { name: "One company", value: "Kestrel and Kestrel Health (kestrel.example)" },
        { name: "Undo", value: "Anyone can undo it for 30 days." },
      ],
    });
    await expect(names()).resolves.toEqual({ companies: [], contacts: [] });
    await allow(jay, target, card);
    await untilSaid(target, "Imported Trade fair.csv");
    await expect(names()).resolves.toEqual({
      companies: ["Kestrel"],
      contacts: ["Ada Bo", "Ren Ito"],
    });
    const [done] = await jay.ask(api.salesImports.list, { workspaceId }, null);
    expect(done).toMatchObject({ newCount: 2, by: { name: "Research" }, isUndone: false });
    const back = await start([], [undoing(done!.id)]);
    const question = await onlyCard(back);
    expect(question.title).toBe("Undo the import of “Trade fair.csv”");
    await expect(contentOf(question.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Goes", value: "2 contacts, 1 company and what others got from this file" },
        { name: "New fields that go", value: "Badge" },
      ],
    });
    await allow(jay, back, question);
    await untilSaid(back, "Undid the import");
    await expect(names()).resolves.toEqual({ companies: [], contacts: [] });
  });

  it("fills in what a known contact does not have", async () => {
    const { workspaceId, start } = await desk();
    const contactId = randomUUID();
    await owner.ask(
      api.contacts.create,
      { workspaceId },
      {
        id: contactId,
        name: "Ren",
        role: null,
        company: { kind: "none" },
        emails: ["ren@kestrel.example"],
        phone: null,
        link: null,
        ownerId: null,
        doNotContact: false,
      },
    );
    const target = await start(["Ren Ito,ren@kestrel.example,,Buyer,12"], [importing("import")]);
    const card = await onlyCard(target);
    expect(card.title).toBe("Fill in 1 contact from “Trade fair.csv”");
    await allow(jay, target, card);
    await untilSaid(target, "Imported Trade fair.csv");
    await expect(
      owner.ask(api.contacts.read, { workspaceId, contactId }, null),
    ).resolves.toMatchObject({ name: "Ren", role: "Buyer" });
  });

  it("asks for new fields by the rule for the settings of Sales", async () => {
    const { start, run, setRule, names, fields, contentOf } = await desk();
    await setRule("import_customers");
    const columns = [
      { column: "Badge", newField: "choice" },
      { column: "Position", newField: "text" },
    ];
    const target = await start(ROWS, [importing("import", { columns })]);
    const card = await onlyCard(target);
    const made = {
      name: "New fields of contacts",
      value: "Position: Text\nBadge: Choice · 12 · 14",
    };
    await expect(contentOf(card.id)).resolves.toMatchObject({
      fields: expect.arrayContaining([made]),
    });
    await expect(fields()).resolves.toEqual([]);

    // The card was allowed too late, and the next call hears why at once.
    await setRule("change_sales_settings", "off");
    await allow(jay, target, card);
    const refusal =
      "“Change the settings of Sales” is switched off for you, so you cannot add fields. Leave out the columns with newField, or ask the owner or an admin to add these fields first. Nothing was changed.";
    await untilRun(owner, target, "complete");
    expect(JSON.stringify((await read(owner, target)).events)).toContain(refusal);
    await expect(run(ROWS, [importing("import", { columns })])).resolves.toEqual([refusal]);
    await expect(names()).resolves.toEqual({ companies: [], contacts: [] });
    await expect(fields()).resolves.toEqual([]);

    // Looking makes none, and neither does an import without them.
    const [seen, done] = await run(ROWS, [importing("look", { columns }), importing("import")]);
    expect(seen).toContain("Looked at Trade fair.csv");
    expect(done).toContain("Imported Trade fair.csv");
  });

  it("imports new fields at once when both rules are on, and says which stay", async () => {
    const { start, run, setRule, askFirst, addField, fields, contentOf, workspaceId } =
      await desk();
    await setRule("import_customers");
    await setRule("change_sales_settings");
    const columns = [
      { column: "Badge", newField: "number" },
      { column: "Position", newField: "text" },
    ];
    const [done] = await run(ROWS, [importing("import", { columns })]);
    expect(done).toContain("Imported Trade fair.csv");
    const [, badge] = await fields();
    await addField("Seat");
    await owner.ask(
      api.salesFields.changeSettings,
      { workspaceId },
      { change: "renameField", id: badge!.id, from: "Badge", to: "Ticket" },
    );
    await askFirst("import_customers");
    const [last] = await jay.ask(api.salesImports.list, { workspaceId }, null);
    const target = await start([], [undoing(last!.id)]);
    const card = await onlyCard(target);
    await expect(contentOf(card.id)).resolves.toMatchObject({
      fields: [
        { name: "Goes" },
        { name: "New fields that go", value: "Position" },
        { name: "New fields that stay, changed or in use", value: "Ticket" },
      ],
    });
    await allow(jay, target, card);
    await untilSaid(target, "New fields that are still there: Ticket.");
    expect((await fields()).map(({ name }) => name)).toEqual(["Ticket", "Seat"]);
  });

  it("says why it cannot, and changes nothing", async () => {
    const { run, setRule, names, workspaceId } = await desk();
    await setRule("import_customers");
    const missing = randomUUID();
    const answers = await run(
      ROWS,
      [
        importing("import", { file: "Else.csv" }),
        importing("import", { columns: [{ column: "Seat", to: null }] }),
        importing("import", { columns: [{ column: "Badge", to: "Seat" }] }),
        importing("import", { columns: [{ column: "Name", newField: "date" }] }),
        importing("import", { columns: [{ column: "Badge", newField: "text" }] }),
        importing("import", { kind: "deal", stages: [{ inFile: "hot", stage: "Hot" }] }),
        undoing(missing),
      ],
      jay,
    );
    expect(answers).toEqual([
      "There is no file called “Else.csv”. The files in this thread are Trade fair.csv. Nothing was changed.",
      "There is no column called “Seat”. The columns are Name, E-Mail, Company, Position, and Badge. Nothing was changed.",
      expect.stringMatching(/^There is no property called “Seat”\. The properties are Name, /u),
      "Two columns cannot make the same new field, and the values of a column have to fit the type of a new field. Look at the file first. Nothing was changed.",
      "Only the owner and admins can add fields, and you work for neither here. Leave these columns out, or ask one of them. Nothing was changed.",
      expect.stringMatching(/^There is no stage called “Hot”\. The stages are /u),
      `There is no import “${missing}”. Nobody imported anything in the last 30 days. Nothing was changed.`,
    ]);
    await expect(names()).resolves.toEqual({ companies: [], contacts: [] });
    await expect(jay.ask(api.salesImports.list, { workspaceId }, null)).resolves.toEqual([]);
    const [first, again] = await run(ROWS, [importing("import"), importing("import")]);
    expect(first).toContain("Imported Trade fair.csv: 2 contacts added with 1 company");
    expect(again).toBe("Everything in Trade fair.csv is here already. Nothing was changed.");
  });
});

describe.concurrent("an agent that merges two customers", () => {
  it("asks with what stays and what goes along", async () => {
    const { start, addCompany, names, contentOf, workspaceId } = await desk();
    const stays = await addCompany("Kestrel", { website: "https://kestrel.example" });
    const other = await addCompany("Kestrel Health", {
      website: "https://kestrel-health.example",
      about: "Hospitals",
    });
    const input = { kind: "company", stays: stays.id, other: other.id, take: ["website"] };
    const target = await start([], [merging(input)]);
    const card = await onlyCard(target);
    expect(card.title).toBe("Merge the company “Kestrel Health” into “Kestrel”");
    await expect(contentOf(card.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Name", value: "Kestrel, not Kestrel Health" },
        {
          name: "Website",
          value: "https://kestrel-health.example/, not https://kestrel.example/",
        },
        { name: "About", value: "Hospitals, which was empty" },
        { name: "For good", value: "It cannot be undone. Old links lead to the one that stays." },
      ],
    });
    await allow(jay, target, card);
    await untilSaid(target, "Merged the company");
    await expect(names()).resolves.toMatchObject({ companies: ["Kestrel"] });
    const now = await jay.ask(api.companies.read, { workspaceId, companyId: other.id }, null);
    expect(now).toMatchObject({
      id: stays.id,
      about: "Hospitals",
      domain: "kestrel-health.example",
    });
    expect(now.activity.at(-1)).toMatchObject({ kind: "merged", by: { name: "Research" } });
  });

  it("does not do what nobody saw, and says why it cannot", async () => {
    const { start, run, addCompany, names, setRule, workspaceId } = await desk();
    const [stays, other] = [await addCompany("Kestrel"), await addCompany("Falcon")];
    const two = { kind: "company", stays: stays.id, other: other.id };
    const target = await start([], [merging(two)]);
    const card = await onlyCard(target);
    await owner.ask(
      api.companies.change,
      { workspaceId, companyId: other.id },
      { property: "name", from: "Falcon", to: "Osprey" },
    );
    await allow(jay, target, card);
    await untilRun(owner, target, "complete");
    await expect(names()).resolves.toMatchObject({ companies: ["Kestrel", "Osprey"] });

    await setRule("merge_customers");
    const answers = await run(
      [],
      [
        merging({ ...two, take: ["Phone"] }),
        merging({ ...two, other: stays.id }),
        merging({ ...two, other: randomUUID() }),
        merging({ ...two, kind: "contact" }),
        merging(two),
        merging(two),
      ],
    );
    expect(answers).toEqual([
      "“Phone” is not to choose. The two differ in Name. Nothing was changed.",
      "stays and other are the same company. Nothing was changed.",
      expect.stringMatching(/^There is no company .* Nothing was changed\.$/u),
      expect.stringMatching(/^There is no contact .* Nothing was changed\.$/u),
      "Merged the company “Osprey” into “Kestrel”.",
      "These two are one already. Nothing was changed.",
    ]);
  });
});
