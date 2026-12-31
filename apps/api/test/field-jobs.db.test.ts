import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { FieldType, FieldValue } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { office, TASKS_ADDRESS } from "./office.ts";

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does eight jobs with fields that the team made, with a real model",
  { timeout: 900_000 },
  async () => {
    const { owner, workspaceId, ask } = await office();
    const list = () => owner.ask(endpoints.deals, { workspaceId }, null);
    const fields = () => owner.ask(api.salesFields.list, { workspaceId }, null);
    const companyId = randomUUID();
    await owner.ask(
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
    const { stages } = await list();
    const addDeal = async (name: string) => {
      const id = randomUUID();
      await owner.ask(
        endpoints.createDeal,
        { workspaceId },
        {
          id,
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
      );
      return id;
    };
    const addField = async (name: string, type: FieldType, choices: Array<string> = []) => {
      const id = randomUUID();
      await owner.ask(
        api.salesFields.changeSettings,
        { workspaceId },
        {
          change: "addField",
          id,
          kind: "deal",
          name,
          type,
          choices: choices.map((choice) => ({ id: randomUUID(), name: choice })),
        },
      );
      return id;
    };
    const set = (dealId: string, fieldId: string, to: FieldValue) =>
      owner.ask(
        endpoints.changeDeal,
        { workspaceId, dealId },
        { property: "field", fieldId, from: null, to },
      );
    /** What a deal has in the field with this name, a choice by its name. */
    const valueIn = async (deal: string, name: string) => {
      const field = (await fields()).find((it) => it.name === name)!;
      const value = (await list()).deals.find((it) => it.name === deal)?.fields[field.id];
      return field.choices.find(({ id }) => id === value)?.name ?? value;
    };
    await addField("Type of work", "choice", ["Website", "App", "Automation"]);
    const hours = await addField("Hours", "number");
    await addField("Starts", "date");
    await addField("Decides", "text");
    await set(await addDeal("Customer portal"), hours, 120);
    await set(await addDeal("Care plan"), hours, 9);
    await addDeal("Website relaunch");

    await ask(
      "Our deal Customer portal is an app, and the deal Website relaunch is a website. Please note the type of work.",
    );
    expect.soft(await valueIn("Customer portal", "Type of work")).toBe("App");
    expect.soft(await valueIn("Website relaunch", "Type of work")).toBe("Website");

    await ask(
      "The work of the deal Customer portal starts on 1 March 2027, and Ren Ito decides about it. Please note both.",
    );
    expect.soft(await valueIn("Customer portal", "Starts")).toBe("2027-03-01");
    expect.soft(await valueIn("Customer portal", "Decides")).toMatch(/Ren Ito/u);

    const most = await ask(
      "Which of our deals takes the most hours, and which has none noted yet?",
    );
    expect.soft(most).toMatch(/Customer portal/u);
    expect.soft(most).toMatch(/Website relaunch/u);

    const small = await ask("Which deals need fewer than 10 hours?");
    expect.soft(small).toMatch(/Care plan/u);

    await ask("Nobody knows the hours of the care plan any more. Please clear them.");
    expect.soft(await valueIn("Care plan", "Hours")).toBeUndefined();

    await ask(
      "Northstar also wants an automation of their invoices, about 40 hours. Please add the deal.",
    );
    const made = (await list()).deals.find(({ name }) => /invoice/iu.test(name));
    expect.soft(await valueIn(made?.name ?? "", "Type of work")).toBe("Automation");
    expect.soft(await valueIn(made?.name ?? "", "Hours")).toBe(40);

    await ask("The care plan is a kind of consulting. Set its type of work to that.");
    expect.soft(await valueIn("Care plan", "Type of work")).toBeUndefined();

    await ask("From now on we want to note for each company how many employees it has.");
    // It asks first, and nobody has answered yet.
    expect.soft(await fields()).toHaveLength(4);
    console.info(JSON.stringify(await list()));
  },
);
