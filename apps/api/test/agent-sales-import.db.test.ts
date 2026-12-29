import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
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
        owner.ask(endpoints.stepResults, { ...target, position: String(position) }, null),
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
    await who.ask(endpoints.ask, target, {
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
  const names = async () => ({
    companies: (await owner.ask(endpoints.companies, { workspaceId }, null)).map(
      ({ name }) => name,
    ),
    contacts: (await owner.ask(endpoints.contacts, { workspaceId }, null)).map(({ name }) => name),
  });
  const contentOf = (requestId: string) =>
    jay.ask(endpoints.requestContent, { workspaceId, requestId }, null);
  return {
    workspaceId,
    setRule: (tool: string) => setRule("on", "ask", agentId, tool),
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
    const [done] = await jay.ask(endpoints.salesImports, { workspaceId }, null);
    expect(done).toMatchObject({ newCount: 2, by: { name: "Research" }, isUndone: false });
    const back = await start([], [undoing(done!.id)]);
    const question = await onlyCard(back);
    expect(question.title).toBe("Undo the import of “Trade fair.csv”");
    await allow(jay, back, question);
    await untilSaid(back, "Undid the import");
    await expect(names()).resolves.toEqual({ companies: [], contacts: [] });
  });

  it("fills in what a known contact does not have", async () => {
    const { workspaceId, start } = await desk();
    const contactId = randomUUID();
    await owner.ask(
      endpoints.createContact,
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
      owner.ask(endpoints.contact, { workspaceId, contactId }, null),
    ).resolves.toMatchObject({ name: "Ren", role: "Buyer" });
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
    await expect(jay.ask(endpoints.salesImports, { workspaceId }, null)).resolves.toEqual([]);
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
    const now = await jay.ask(endpoints.company, { workspaceId, companyId: other.id }, null);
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
      endpoints.changeCompany,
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
