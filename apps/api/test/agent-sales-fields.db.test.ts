import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { FieldType, FieldValues, SalesKind } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { calls, jay, onlyCard, owner, team } from "./cards.ts";
import { read, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const findDeals = (input: object = {}): Call => ({ name: "find_deals", input });
const findCompanies = (input: object = {}): Call => ({
  name: "find_customers",
  input: { kind: "company", ...input },
});
const changeDeal = (id: string, input: object): Call => ({
  name: "change_deal",
  input: { id, ...input },
});
const changeCustomer = (kind: string, id: string, name: string, to: unknown): Call => ({
  name: "change_customer",
  input: { kind, id, change: { property: "field", name, to } },
});
const settings = (to: object): Call => ({ name: "change_sales_settings", input: { change: to } });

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

/** A team with the company Northstar, fields of deals, and what each call of its agent gave. */
async function desk() {
  const { ask, ...rest } = await team();
  const { workspaceId } = rest;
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
  const addDeal = async (name: string) =>
    (
      await owner.ask(
        api.deals.create,
        { workspaceId },
        {
          id: randomUUID(),
          name,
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
      )
    ).id;
  const addField = async (
    name: string,
    type: FieldType,
    choices: Array<string> = [],
    kind: SalesKind = "deal",
  ) => {
    await owner.ask(
      api.salesFields.changeSettings,
      { workspaceId },
      {
        change: "addField",
        id: randomUUID(),
        kind,
        name,
        type,
        choices: choices.map((choice) => ({ id: randomUUID(), name: choice })),
      },
    );
  };
  await addField("Type of work", "choice", ["Website", "App"]);
  await addField("Hours", "number");
  await addField("Starts", "date");
  await addField("Decided by", "text");
  const start = async (tools: Array<Call>, who = owner) => {
    const target = await ask(calls(...tools), undefined, who);
    await untilRun(who, target, "complete");
    return target;
  };
  /** The values of a deal, a company or a contact by the name of the field. */
  const valuesOf = async (values: FieldValues) => {
    const fields = await owner.ask(api.salesFields.list, { workspaceId }, null);
    return Object.fromEntries(
      fields.flatMap(({ id, name, choices }) =>
        id in values
          ? [[name, choices.find((choice) => choice.id === values[id])?.name ?? values[id]]]
          : [],
      ),
    );
  };
  return {
    ...rest,
    companyId,
    addDeal,
    addField,
    start,
    run: async (...tools: Array<Call>) => results(await start(tools)),
    dealNow: async (dealId: string) => {
      const deal = await owner.ask(api.deals.read, { workspaceId, dealId }, null);
      return { ...deal, values: await valuesOf(deal.fields) };
    },
    valuesOf,
  };
}

describe.concurrent("tools for fields of your own", () => {
  it("set and clear values by name, and say who did", async () => {
    const { addDeal, run, dealNow } = await desk();
    const id = await addDeal("Customer portal");
    await expect(
      run(
        changeDeal(id, {
          fields: [
            { name: "type of work", value: "app" },
            { name: "Hours", value: 7.5 },
            { name: "Starts", value: "2027-02-01" },
            { name: "Decided by", value: "Kai" },
          ],
        }),
        changeDeal(id, { fields: [{ name: "Hours", value: null }] }),
        changeDeal(id, { fields: [{ name: "Hours", value: null }] }),
      ),
    ).resolves.toEqual([
      "Changed the deal “Customer portal”: type of work None → App, hours None → 7.5, starts None → 2027-02-01, decided by None → Kai.",
      "Changed the deal “Customer portal”: hours 7.5 → None.",
      "“Customer portal” is already so. Nothing was changed.",
    ]);
    const { values, activity } = await dealNow(id);
    expect(values).toEqual({ "Type of work": "App", Starts: "2027-02-01", "Decided by": "Kai" });
    expect(activity.at(-1)).toMatchObject({
      kind: "field",
      by: { name: "Research" },
      field: { name: "Hours" },
      from: 7.5,
      to: null,
    });
  });

  it("refuse a wrong value, field or choice with what there is, and change nothing", async () => {
    const { addDeal, run, dealNow } = await desk();
    const id = await addDeal("Customer portal");
    const set = (name: string, value: unknown) =>
      changeDeal(id, { name: "Portal", fields: [{ name, value }] });
    await expect(
      run(
        set("Hours", "many"),
        set("Type of work", "Poster"),
        set("Starts", "soon"),
        set("Budget", 7),
      ),
    ).resolves.toEqual([
      "Hours takes a number, such as 40 or 7.5. “many” is not one. Nothing was saved.",
      "There is no choice called “Poster”. The choices of Type of work are Website and App. Nothing was saved.",
      "Starts takes a day, such as 2027-01-29. “soon” is not one. Nothing was saved.",
      "There is no field called “Budget”. The fields of deals are Type of work, Hours, Starts, and Decided by. Nothing was saved.",
    ]);
    await expect(dealNow(id)).resolves.toMatchObject({ name: "Customer portal", values: {} });
  });

  it("filter and order by them, and find their words", async () => {
    const { addDeal, run } = await desk();
    const [website, portal] = [await addDeal("Website"), await addDeal("Customer portal")];
    await addDeal("Audit");
    await run(
      changeDeal(website, {
        fields: [
          { name: "Hours", value: 9 },
          { name: "Type of work", value: "Website" },
        ],
      }),
      changeDeal(portal, {
        fields: [
          { name: "Hours", value: 10 },
          { name: "Type of work", value: "App" },
          { name: "Decided by", value: "The board" },
        ],
      }),
    );
    const [audit, app, site] = ["Audit", "Customer portal", "Website"].map(
      (name) => `- **${name}** · Northstar · Lead · No value yet`,
    );
    const by = (filter: object) => findDeals({ fields: [filter] });
    await expect(
      run(
        findDeals({ orderField: "hours" }),
        by({ name: "Type of work", choices: ["app"] }),
        by({ name: "Type of work", choices: ["app"], none: true }),
        by({ name: "Hours", from: 9.5 }),
        by({ name: "Hours", none: true }),
        by({ name: "Decided by", words: "BOARD" }),
        findDeals({ words: "board" }),
        by({ name: "Hours", words: "9" }),
        by({ name: "Type of work", choices: ["Poster"] }),
        findDeals({ orderField: "Budget" }),
      ),
    ).resolves.toEqual([
      `${site}\n${app}\n${audit}`,
      app,
      `${audit}\n${app}`,
      app,
      audit,
      app,
      app,
      "Hours is a number. Filter it with from and to, or with none for those without a value.",
      "There is no choice called “Poster”. The choices of Type of work are Website and App.",
      "There is no field called “Budget”. The fields of deals are Type of work, Hours, Starts, and Decided by.",
    ]);
  });

  it("stand in the activity of a deal and of its company, and order beside the last contact", async () => {
    const { companyId, addDeal, addField, run } = await desk();
    await addField("Size", "number", [], "company");
    const id = await addDeal("Customer portal");
    await run(
      changeDeal(id, { fields: [{ name: "Type of work", value: "App" }] }),
      changeCustomer("company", companyId, "Size", 400),
      { name: "create_customer", input: { kind: "company", name: "Halden" } },
      { name: "create_customer", input: { kind: "company", name: "Arbor" } },
      {
        name: "log_activity",
        input: { kind: "call", on: "deal", id, day: "2026-12-03", text: "Asks for a pilot." },
      },
    );
    const [deal, company, byContact, byField] = await run(
      { name: "read_deal", input: { id } },
      { name: "read_customer", input: { kind: "company", id: companyId } },
      findCompanies({ order: "lastContact" }),
      findCompanies({ orderField: "Size" }),
    );
    expect(deal).toContain("Research: Type of work None → App");
    expect(company).toContain("Research: Customer portal: Type of work None → App");
    expect(company).toContain("Research: Size None → 400");
    const order = "- **Northstar** · Prospect\n- **Arbor** · Prospect\n- **Halden** · Prospect";
    expect([byContact, byField]).toEqual([order, order]);
  });

  it("go with a new deal, company and contact, and read back", async () => {
    const { workspaceId, companyId, addField, run, valuesOf } = await desk();
    await addField("Size", "number", [], "company");
    await addField("Met at", "text", [], "contact");
    const said = await run(
      {
        name: "create_deal",
        input: { name: "Shop", customer: companyId, fields: [{ name: "Hours", value: 40 }] },
      },
      {
        name: "create_customer",
        input: { kind: "company", name: "Halden", fields: [{ name: "Size", value: 12 }] },
      },
      {
        name: "create_customer",
        input: { kind: "contact", name: "Kai Brandt", fields: [{ name: "Met at", value: "Fair" }] },
      },
      {
        name: "create_customer",
        input: { kind: "contact", name: "Lea", fields: [{ name: "Size", value: 12 }] },
      },
      changeCustomer("company", companyId, "size", 400),
      changeCustomer("company", companyId, "size", "large"),
    );
    const found = await run(
      findCompanies({ fields: [{ name: "Size", from: 100 }] }),
      findCompanies({ orderField: "Size" }),
      { name: "read_customer", input: { kind: "company", id: companyId } },
    );
    expect(said).toEqual([
      "Created the deal “Shop” for “Northstar” in Lead.",
      "Created the company “Halden”.",
      "Created the contact “Kai Brandt”.",
      "There is no field called “Size”. The fields of contacts are Met at. Nothing was saved.",
      "Changed the company “Northstar”: size None → 400.",
      "Size takes a number, such as 40 or 7.5. “large” is not one. Nothing was saved.",
    ]);
    expect(found).toEqual([
      "- **Northstar** · Prospect",
      "- **Halden** · Prospect\n- **Northstar** · Prospect",
      expect.stringContaining("Size: 400"),
    ]);
    const contacts = await owner.ask(api.contacts.list, { workspaceId }, null);
    expect(contacts).toHaveLength(1);
    await expect(valuesOf(contacts[0]!.fields)).resolves.toEqual({ "Met at": "Fair" });
    const { deals } = await owner.ask(api.deals.list, { workspaceId }, null);
    await expect(valuesOf(deals[0]!.fields)).resolves.toEqual({ Hours: 40 });
  });
});

describe.concurrent("the fields themselves", () => {
  it("are managed by an agent of the owner, each by its name", async () => {
    const { agentId, setRule, start } = await desk();
    await setRule("on", "ask", agentId, "change_sales_settings");
    const field = { of: "deal", field: "Type of work" };
    const target = await start([
      settings({
        what: "addField",
        of: "contact",
        name: "Role",
        type: "choice",
        choices: ["Buys"],
      }),
      settings({ what: "addField", of: "deal", name: "hours", type: "text" }),
      settings({ what: "addField", of: "deal", name: "Kind", type: "choice" }),
      settings({ what: "renameField", of: "deal", field: "Decided by", to: "Who decides" }),
      settings({ what: "addChoice", ...field, choice: "Care plan" }),
      settings({ what: "addChoice", of: "deal", field: "Hours", choice: "Many" }),
      settings({ what: "renameChoice", ...field, choice: "app", to: "Mobile app" }),
      settings({
        what: "orderChoices",
        ...field,
        choices: ["Care plan", "Website", "Mobile app"],
      }),
      settings({ what: "deleteField", ...field, choice: "Website" }),
      settings({ what: "deleteChoice", ...field }),
      settings({ what: "renameChoice", ...field, choice: "Website" }),
      settings({ what: "deleteChoice", ...field, choice: "Website" }),
      settings({ what: "deleteField", of: "deal", field: "Starts" }),
      settings({
        what: "orderFields",
        of: "deal",
        fields: ["Who decides", "Hours", "Type of work"],
      }),
    ]);
    const said = await results(target);
    expect(said).toEqual([
      "Add the field “Role” to contacts: done. The fields of contacts are Role (Buys).",
      "Another field has this name already. Nothing was changed.",
      expect.stringContaining("A field of the type choice needs choices"),
      expect.stringContaining("Who decides (text)."),
      expect.stringContaining("Type of work (Website, App, Care plan)"),
      "Hours is a number, and only a choice has choices. Nothing was changed.",
      expect.stringContaining("(Website, Mobile app, Care plan)"),
      expect.stringContaining("(Care plan, Website, Mobile app)"),
      "deleteField deletes the whole field. deleteChoice deletes one choice of it. Nothing was changed.",
      "deleteChoice needs choice, the name of the choice. Nothing was changed.",
      "It needs to, the new name. Nothing was changed.",
      expect.stringContaining("(Care plan, Mobile app)"),
      expect.not.stringContaining("Starts (date)"),
      "Order the fields of deals: done. The fields of deals are Who decides (text), Hours (number), and Type of work (Care plan, Mobile app).",
    ]);
  });

  it("ask first, and say how many deals lose a value", async () => {
    const { workspaceId, addDeal, run, start } = await desk();
    const deals = [await addDeal("Website"), await addDeal("Customer portal")];
    await addDeal("Audit");
    await run(...deals.map((id) => changeDeal(id, { fields: [{ name: "Hours", value: 9 }] })));
    const asked = await start([settings({ what: "deleteField", of: "deal", field: "hours" })]);
    const card = await onlyCard(asked);
    expect(card.title).toBe("Delete the field “Hours” of deals");
    await expect(
      jay.ask(api.requests.readContent, { workspaceId, requestId: card.id }, null),
    ).resolves.toEqual({
      kind: "fields",
      fields: [{ name: "Used by", value: "2. Their values go too." }],
    });
    await owner.ask(api.deals.trash, { workspaceId, dealId: deals[0]! }, null);
    const again = await onlyCard(
      await start([settings({ what: "deleteField", of: "deal", field: "hours" })]),
    );
    await expect(
      jay.ask(api.requests.readContent, { workspaceId, requestId: again.id }, null),
    ).resolves.toMatchObject({
      fields: [{ name: "Used by", value: "1, and 1 in Trash. Their values go too." }],
    });
  });
});
