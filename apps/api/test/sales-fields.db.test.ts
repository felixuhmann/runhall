import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type {
  ChangeFieldInput,
  ChangeFieldSettings,
  Deal,
  FieldType,
  FieldValue,
  SalesKind,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { found, join, outcome, person, problem } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

/** A workspace with a member, a company, a contact and a deal. */
async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  const [companyId, contactId, dealId] = [randomUUID(), randomUUID(), randomUUID()];
  await ana.ask(
    endpoints.createCompany,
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
  await ana.ask(
    endpoints.createContact,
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
      doNotContact: false,
    },
  );
  const { stages } = await ana.ask(endpoints.deals, { workspaceId }, null);
  const addDeal = async (id = randomUUID()) => {
    await ana.ask(
      endpoints.createDeal,
      { workspaceId },
      {
        id,
        name: "Customer portal",
        description: "",
        companyId,
        stageId: stages[0]!.id,
        ownerId: null,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
      },
    );
    return id;
  };
  await addDeal(dealId);
  const settings = (input: ChangeFieldSettings, editor = ana) =>
    outcome(editor.call(api.salesFields.changeSettings, { workspaceId }, input));
  const addField = async (
    name: string,
    type: FieldType,
    { kind = "deal", choices = [] }: { kind?: SalesKind; choices?: Array<string> } = {},
  ) => {
    const id = randomUUID();
    const named = choices.map((choice) => ({ id: randomUUID(), name: choice }));
    await expect(
      settings({ change: "addField", id, kind, name, type, choices: named }),
    ).resolves.toEqual(done);
    return { id, choices: named.map((choice) => choice.id) };
  };
  const change = (input: ChangeFieldInput, id = dealId, editor = ana) =>
    editor.call(endpoints.changeDeal, { workspaceId, dealId: id }, input);
  const set = async (fieldId: string, to: FieldValue | null, id = dealId) => {
    const { fields } = await deal(id);
    const input = { property: "field", fieldId, from: fields[fieldId] ?? null, to } as const;
    const [status, body] = await outcome(change(input, id));
    return status === 200 ? "saved" : [status, body];
  };
  const deal = (id = dealId) => ana.ask(endpoints.deal, { workspaceId, dealId: id }, null);
  const fields = (reader = ana) => reader.ask(api.salesFields.list, { workspaceId }, null);
  return {
    workspaceId,
    companyId,
    contactId,
    dealId,
    addDeal,
    settings,
    addField,
    change,
    set,
    deal,
    fields,
  };
}

const said = (activity: Deal["activity"]) =>
  activity.map(({ at: _, thread: __, by, ...line }) => ({ ...line, by: by.name }));
const done = [200, "null"];
const invalid = problem(400, "invalid");
const refused = problem(409, "changed_elsewhere");

describe("the fields of a workspace", () => {
  it("are added, renamed and ordered, each name once for one kind", async () => {
    const { settings, addField, fields } = await team();
    const hours = await addField("Hours", "number");
    const work = await addField("Type of work", "choice", { choices: ["Website", "App"] });
    await addField("Hours", "number", { kind: "company" });
    const again: Extract<ChangeFieldSettings, { change: "addField" }> = {
      change: "addField",
      id: hours.id,
      kind: "deal",
      name: "Hours",
      type: "number",
      choices: [],
    };
    await expect(settings(again)).resolves.toEqual(done);
    await expect(settings({ ...again, id: randomUUID(), name: "HOURS" })).resolves.toEqual(
      problem(409, "field_exists"),
    );
    await expect(
      settings({ ...again, id: randomUUID(), name: "Kind", type: "choice" }),
    ).resolves.toEqual(invalid);
    const twice = [
      { id: randomUUID(), name: "App" },
      { id: randomUUID(), name: "app" },
    ];
    await expect(
      settings({ ...again, id: randomUUID(), name: "Kind", type: "choice", choices: twice }),
    ).resolves.toEqual(problem(409, "choice_exists"));

    const rename = {
      change: "renameField",
      id: hours.id,
      from: "Hours",
      to: "Hours a month",
    } as const;
    await expect(settings({ ...rename, to: "type of work" })).resolves.toEqual(
      problem(409, "field_exists"),
    );
    await expect(settings(rename)).resolves.toEqual(done);
    await expect(settings({ ...rename, to: "Days" })).resolves.toEqual(refused);
    const now = [hours.id, work.id];
    const order = { change: "orderFields", kind: "deal", from: now, to: now.toReversed() } as const;
    await expect(settings({ ...order, to: [hours.id, hours.id] })).resolves.toEqual(invalid);
    await expect(settings(order)).resolves.toEqual(done);
    await expect(settings({ ...order, to: [hours.id] })).resolves.toEqual(refused);
    const all = await fields();
    expect(all.map(({ kind, name, type }) => `${kind} ${name} ${type}`)).toEqual([
      "company Hours number",
      "deal Type of work choice",
      "deal Hours a month number",
    ]);
  });

  it("have choices that are added, renamed and ordered", async () => {
    const { settings, addField, fields, dealId, set, deal } = await team();
    const { id: fieldId, choices } = await addField("Type of work", "choice", {
      choices: ["Website", "App"],
    });
    const [website, app] = [choices[0]!, choices[1]!];
    await expect(set(fieldId, app)).resolves.toBe("saved");
    const care = randomUUID();
    const add = { change: "addChoice", fieldId, id: care, name: "Care plan" } as const;
    await expect(settings(add)).resolves.toEqual(done);
    await expect(settings(add)).resolves.toEqual(done);
    await expect(settings({ ...add, id: randomUUID(), name: "APP" })).resolves.toEqual(
      problem(409, "choice_exists"),
    );
    await expect(
      settings({ change: "renameChoice", fieldId, id: app, from: "App", to: "Mobile app" }),
    ).resolves.toEqual(done);
    await expect(
      settings({
        change: "orderChoices",
        fieldId,
        from: [website, app, care],
        to: [care, app, website],
      }),
    ).resolves.toEqual(done);
    expect((await fields())[0]?.choices.map(({ name }) => name)).toEqual([
      "Care plan",
      "Mobile app",
      "Website",
    ]);
    // Whoever has the choice still has it, and what happened keeps the old name.
    const { fields: values, activity } = await deal(dealId);
    expect(values).toEqual({ [fieldId]: app });
    expect(said(activity).at(-1)).toMatchObject({ kind: "field", from: null, to: "App" });
  });

  it("belong to the owner and admins, and everyone reads and fills them", async () => {
    const { settings, addField, fields, change } = await team();
    const { id } = await addField("Hours", "number");
    await expect(settings({ change: "deleteField", id }, sam)).resolves.toEqual(
      problem(403, "forbidden"),
    );
    await expect(fields(sam)).resolves.toMatchObject([{ name: "Hours" }]);
    const response = await change(
      { property: "field", fieldId: id, from: null, to: 40 },
      undefined,
      sam,
    );
    expect(response.status).toBe(200);
  });
});

describe("the values of fields", () => {
  it("are kept by their type on a company, a contact and a deal, with who set them", async () => {
    const { workspaceId, companyId, contactId, addField, set, deal } = await team();
    const hours = await addField("Hours", "number");
    const start = await addField("Starts", "date");
    const note = await addField("Decided by", "text");
    const work = await addField("Type of work", "choice", { choices: ["Website", "App"] });
    const app = work.choices[1]!;
    await set(hours.id, 7.5);
    await set(start.id, "2027-02-28");
    await set(note.id, "  The board ");
    await set(work.id, app);
    const all = {
      [hours.id]: 7.5,
      [start.id]: "2027-02-28",
      [note.id]: "The board",
      [work.id]: app,
    };
    await expect(deal()).resolves.toMatchObject({ fields: all });
    const { deals } = await ana.ask(endpoints.deals, { workspaceId }, null);
    expect(deals[0]?.fields).toEqual(all);
    await set(hours.id, null);
    const { fields, activity } = await deal();
    expect(Object.keys(fields)).toHaveLength(3);
    expect(said(activity).slice(-2)).toEqual([
      {
        kind: "field",
        field: { id: work.id, name: "Type of work", type: "choice" },
        from: null,
        to: "App",
        by: "Ana",
      },
      {
        kind: "field",
        field: { id: hours.id, name: "Hours", type: "number" },
        from: 7.5,
        to: null,
        by: "Ana",
      },
    ]);

    const size = await addField("Size", "number", { kind: "company" });
    const met = await addField("Met at", "text", { kind: "contact" });
    const first = { property: "field", from: null } as const;
    const company = await ana.ask(
      endpoints.changeCompany,
      { workspaceId, companyId },
      { ...first, fieldId: size.id, to: 0 },
    );
    expect(company.fields).toEqual({ [size.id]: 0 });
    expect(company.activity.slice(-2)).toMatchObject([
      {
        kind: "deal",
        deal: { name: "Customer portal" },
        line: { kind: "field", field: { name: "Hours" }, from: 7.5, to: null },
      },
      { kind: "field", to: 0 },
    ]);
    const contact = await ana.ask(
      endpoints.changeContact,
      { workspaceId, contactId },
      { ...first, fieldId: met.id, to: "A fair" },
    );
    expect(contact.fields).toEqual({ [met.id]: "A fair" });
    expect(contact.activity.at(-1)).toMatchObject({ kind: "field", to: "A fair" });
  });

  it("refuse another type, a choice of another field and a field of another kind", async () => {
    const { addField, set, deal } = await team();
    const hours = await addField("Hours", "number");
    const start = await addField("Starts", "date");
    const work = await addField("Type of work", "choice", { choices: ["App"] });
    const other = await addField("Place", "choice", { choices: ["Vienna"] });
    const size = await addField("Size", "number", { kind: "company" });
    for (const [fieldId, value] of [
      [hours.id, "many"],
      [start.id, "soon"],
      [work.id, "App"],
      [work.id, other.choices[0]!],
      [size.id, 7],
      [randomUUID(), 7],
    ] as const) {
      await expect(set(fieldId, value)).resolves.toEqual(invalid);
    }
    const { fields, activity } = await deal();
    expect(fields).toEqual({});
    expect(activity).toHaveLength(1);
  });

  it("collide only in the same field, and the same value twice is one change", async () => {
    const { addField, change, deal } = await team();
    const hours = await addField("Hours", "number");
    const days = await addField("Days", "number");
    const first = { property: "field", fieldId: hours.id, from: null } as const;
    const status = async (input: ChangeFieldInput, editor = ana) =>
      (await outcome(change(input, undefined, editor)))[0];
    await expect(status({ ...first, to: 40 })).resolves.toBe(200);
    await expect(outcome(change({ ...first, to: 50 }, undefined, sam))).resolves.toEqual(refused);
    await expect(status({ ...first, to: 40 }, sam)).resolves.toBe(200);
    await expect(status({ ...first, fieldId: days.id, to: 5 }, sam)).resolves.toBe(200);
    const { fields, activity } = await deal();
    expect(fields).toEqual({ [hours.id]: 40, [days.id]: 5 });
    expect(activity).toHaveLength(3);
  });

  it("are counted before they go, also those in Trash", async () => {
    const { workspaceId, dealId, addDeal, addField, set, fields } = await team();
    const work = await addField("Type of work", "choice", { choices: ["Website", "App"] });
    const [website = "", app = ""] = work.choices;
    const hours = await addField("Hours", "number");
    const [second, third] = [await addDeal(), await addDeal()];
    await set(work.id, website);
    await set(work.id, app, second);
    await set(work.id, app, third);
    await set(hours.id, 4, second);
    for (const id of [second, third]) {
      await ana.ask(endpoints.trashDeal, { workspaceId, dealId: id }, null);
    }
    const uses = (fieldId: string, who = sam) =>
      who.ask(api.salesFields.countUses, { workspaceId, fieldId }, null);
    const ofWork = await uses(work.id);
    expect(ofWork).toHaveLength(2);
    expect(ofWork).toContainEqual({ choiceId: website, count: 1, inTrash: 0 });
    expect(ofWork).toContainEqual({ choiceId: app, count: 0, inTrash: 2 });
    await expect(uses(hours.id)).resolves.toEqual([{ choiceId: null, count: 0, inTrash: 1 }]);
    await expect(
      outcome(sam.call(api.salesFields.countUses, { workspaceId, fieldId: dealId }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
    await expect(fields()).resolves.toHaveLength(2);
  });

  it("go with a deleted field, or with a deleted choice, and the activity says so", async () => {
    const { addDeal, addField, set, deal, settings, fields } = await team();
    const work = await addField("Type of work", "choice", { choices: ["Website", "App"] });
    const hours = await addField("Hours", "number");
    const [website, app] = [work.choices[0]!, work.choices[1]!];
    const other = await addDeal();
    await set(work.id, app);
    await set(work.id, website, other);
    await set(hours.id, 40);
    const remove = { change: "deleteChoice", fieldId: work.id, id: app } as const;
    await expect(settings(remove)).resolves.toEqual(done);
    await expect(settings(remove)).resolves.toEqual(done);
    await expect(set(work.id, app)).resolves.toEqual(invalid);
    expect((await deal()).fields).toEqual({ [hours.id]: 40 });
    expect((await deal(other)).fields).toEqual({ [work.id]: website });

    await expect(settings({ change: "deleteField", id: hours.id })).resolves.toEqual(done);
    await expect(settings({ change: "deleteField", id: work.id })).resolves.toEqual(done);
    await expect(fields()).resolves.toEqual([]);
    const { fields: values, activity } = await deal();
    expect(values).toEqual({});
    expect(said(activity).slice(-2)).toMatchObject([
      { kind: "field", field: { name: "Type of work" }, from: "App", to: null, by: "Ana" },
      { kind: "field", field: { name: "Hours" }, from: 40, to: null, by: "Ana" },
    ]);
  });
});
