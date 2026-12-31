import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { api, endpoints } from "@company/shared";
import type { CreateCompanyInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { read } from "./harness.ts";
import { office, TASKS_ADDRESS } from "./office.ts";

const FAIR = `First Name,Last Name,Email,Company Name,Job Title,Phone Number,Lead Status
Ren,Ito,ren@northstar.example,Northstar,Buyer,+43 1 555 01,OPEN
Lea,Brandt,lea@brightwater.example,Brightwater,Head of care,+43 1 555 02,NEW
Kai,Moreno,kai@halden.example,Halden Studio,Owner,+43 1 555 03,OPEN
,,,,,,`;
const CLIENTS = `Firma;Webseite;Branche;Umsatz 2025
Quill Labs;https://quill.example;Software;1.250.000,00
Osprey Handel;https://osprey.example;Großhandel;830.000,50
Tern Logistik;https://tern.example;Logistik;2.000.000,00
Heron Werke;https://heron.example;Großhandel;410.000,00`;
const DEALS = `Title,Organization,Value,Stage,Expected close date
Warehouse app,Osprey Handel,18500,Offer sent,2027-02-26
Route planner,Tern Logistik,42000,Talks,2027-03-31`;
const NEWSLETTER = `Name,Email,Phone,Company
Mia Voss,mia@brightwater.example,+43 1 555 09,Brightwater
Jon Hale,jon@quill.example,+43 1 555 10,Quill Labs`;

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does ten jobs with files and customers that are there twice with a real model",
  { timeout: 900_000 },
  async () => {
    const { owner, workspaceId, agentId, ask, done } = await office();
    const address = { workspaceId };
    const companies = () => owner.ask(endpoints.companies, address, null);
    const contacts = () => owner.ask(endpoints.contacts, address, null);
    const company = async (name: string) => (await companies()).find((it) => it.name === name);
    const contact = async (name: string) => (await contacts()).find((it) => it.name === name);
    const allowAll = async (conversationId: string) => {
      const target = { workspaceId, conversationId };
      const { requests, events } = await read(owner, target);
      for (const { id } of requests) {
        await owner.ask(
          endpoints.decide,
          { workspaceId, requestId: id },
          { decision: "allow", allowance: "once" },
        );
      }
      const steps = events.filter(({ kind }) => kind === "step").length;
      while (
        requests.length > 0 &&
        (await read(owner, target)).events.filter(({ kind }) => kind === "step").length === steps
      ) {
        await sleep(500);
      }
      if (requests.length > 0) {
        await done(conversationId, "(allowed)");
      }
      return requests.map(({ title }) => title);
    };
    /** Sends a message with a file, and allows what the agent asks for. */
    const send = async (question: string, file: { name: string; text: string } | null = null) => {
      const conversationId = randomUUID();
      const files = file ? [(await owner.upload(workspaceId, file.name, file.text)).id] : [];
      await owner.ask(
        endpoints.ask,
        { workspaceId, conversationId },
        { question, agentId, shared: true, files, skills: [] },
      );
      const answer = await done(conversationId, question);
      return { answer, cards: await allowAll(conversationId) };
    };
    const addCompany = (name: string, input: Partial<CreateCompanyInput>) =>
      owner.ask(endpoints.createCompany, address, {
        id: randomUUID(),
        name,
        website: null,
        about: null,
        relationship: "prospect",
        ownerId: null,
        labelIds: [],
        ...input,
      });

    const fair = { name: "Trade fair.csv", text: FAIR };
    const looked = await send(
      "What would we get out of this file? Do not import it yet, please.",
      fair,
    );
    expect.soft(looked.cards).toEqual([]);
    expect.soft(looked.answer).toMatch(/3|three/iu);
    expect.soft(await contacts()).toHaveLength(0);

    await send("These are the people we met at the trade fair. Bring them into Sales.", fair);
    expect
      .soft((await contacts()).map(({ name }) => name).toSorted())
      .toEqual(["Kai Moreno", "Lea Brandt", "Ren Ito"]);
    expect.soft(await company("Halden Studio")).toBeDefined();

    const twice = await send("Bring these people into Sales.", fair);
    expect.soft(twice.cards).toEqual([]);
    expect.soft(await contacts()).toHaveLength(3);

    await send("Take the import of the trade fair back.");
    expect.soft(await contacts()).toHaveLength(0);
    expect.soft(await companies()).toHaveLength(0);

    await send("Bitte importiere diese Firmen. Die Branche brauchen wir auch, den Umsatz nicht.", {
      name: "Kunden.csv",
      text: CLIENTS,
    });
    expect.soft(await companies()).toHaveLength(4);
    const fields = await owner.ask(api.salesFields.list, address, null);
    expect.soft(fields.map(({ name }) => name)).toEqual(["Branche"]);

    await send(
      "Import our deals from Pipedrive. “Offer sent” is what we call Proposal here, and “Talks” is Negotiation.",
      { name: "deals.csv", text: DEALS },
    );
    const { deals } = await owner.ask(endpoints.deals, address, null);
    const short = deals.map((it) =>
      [it.name, it.company.name, it.stage.name, it.once, it.closesOn].join(", "),
    );
    expect
      .soft(short.toSorted())
      .toEqual([
        "Route planner, Tern Logistik, Negotiation, 4200000, 2027-03-31",
        "Warehouse app, Osprey Handel, Proposal, 1850000, 2027-02-26",
      ]);

    await send("Add these people, but without their phone numbers.", {
      name: "Newsletter.csv",
      text: NEWSLETTER,
    });
    expect.soft(await contact("Mia Voss")).toMatchObject({ phone: null });
    expect.soft(await contact("Jon Hale")).toMatchObject({
      phone: null,
      company: { name: "Quill Labs" },
    });

    const osprey = await addCompany("Osprey Handel GmbH", { about: "Wholesale of garden tools" });
    await addCompany("Heron Consulting", { website: "https://heron-consulting.example" });
    const doubles = await ask("Do we have a company in Sales twice?");
    expect.soft(doubles).toContain(osprey.id);
    expect.soft(await companies()).toHaveLength(7);

    await send(
      "Osprey Handel and Osprey Handel GmbH are one company. Make them one that is called Osprey Handel GmbH.",
    );
    expect.soft(await company("Osprey Handel")).toBeUndefined();
    expect.soft(await company("Osprey Handel GmbH")).toMatchObject({
      about: "Wholesale of garden tools",
      domain: "osprey.example",
    });

    const addJon = (name: string, email: string, phone: string) =>
      owner.ask(endpoints.createContact, address, {
        id: randomUUID(),
        name,
        role: null,
        company: { kind: "none" },
        emails: [email],
        phone,
        link: null,
        ownerId: null,
        doNotContact: false,
      });
    await addJon("Jonathan Hale", "jonathan@hale.example", "+43 1 555 77");
    await send("Jonathan Hale is the same person as Jon Hale at Quill Labs. Keep Jon Hale.");
    expect.soft(await contact("Jonathan Hale")).toBeUndefined();
    expect.soft(await contact("Jon Hale")).toMatchObject({
      phone: "+43 1 555 77",
      company: { name: "Quill Labs" },
    });
    console.info(JSON.stringify([await companies(), await contacts()]));
  },
);
