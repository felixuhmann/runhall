import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { CreateDealInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addIssue } from "./harness.ts";
import { office, TASKS_ADDRESS } from "./office.ts";

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does ten jobs across sales and work with a real model",
  { timeout: 900_000 },
  async () => {
    const { owner, ana, ben, workspaceId, ask } = await office();
    const list = () => owner.ask(endpoints.deals, { workspaceId }, null);
    const named = async (name: string) => (await list()).deals.find((it) => it.name === name);
    const { stages } = await list();
    const addCompany = async (name: string, contact: string, email: string) => {
      const [companyId, contactId] = [randomUUID(), randomUUID()];
      await owner.ask(
        endpoints.createCompany,
        { workspaceId },
        {
          id: companyId,
          name,
          website: null,
          about: null,
          relationship: "prospect",
          ownerId: null,
          labelIds: [],
        },
      );
      await owner.ask(
        endpoints.createContact,
        { workspaceId },
        {
          id: contactId,
          name: contact,
          role: null,
          company: { kind: "known", id: companyId },
          emails: [email],
          phone: null,
          link: null,
          ownerId: null,
          doNotContact: false,
        },
      );
      return { companyId, contactIds: [contactId] };
    };
    const addDeal = (
      name: string,
      stage: string,
      input: Pick<CreateDealInput, "companyId" | "contactIds"> & Partial<CreateDealInput>,
    ) =>
      owner.ask(
        endpoints.createDeal,
        { workspaceId },
        {
          id: randomUUID(),
          name,
          description: "",
          stageId: stages.find((it) => it.name === stage)!.id,
          ownerId: null,
          once: null,
          monthly: null,
          closesOn: null,
          source: null,
          sentById: null,
          labelIds: [],
          ...input,
        },
      );
    const northstar = await addCompany("Northstar", "Ren Ito", "ren@northstar.example");
    const brightwater = await addCompany("Brightwater", "Lea Brandt", "lea@brightwater.example");
    const halden = await addCompany("Halden Studio", "Kai Moreno", "kai@halden.example");
    await addDeal("Customer portal", "Proposal", {
      ...northstar,
      ownerId: ana.id,
      once: 2_400_000,
      monthly: 180_000,
      closesOn: "2027-01-29",
    });
    await addDeal("Care plan", "Qualified", {
      ...brightwater,
      ownerId: ana.id,
      monthly: 240_000,
      description: "Lea likes the plan. Her board wants to see two references before it decides.",
    });
    await addDeal("Website relaunch", "Negotiation", {
      ...halden,
      ownerId: ben.id,
      once: 1_850_000,
      closesOn: "2027-01-08",
    });
    await addIssue(owner, workspaceId, { title: "Write the offer for Northstar", body: "" });

    const worth = await ask("What are Ana's deals worth together?");
    expect.soft(worth).toMatch(/24[.,\s]?000/u);
    expect.soft(worth).toMatch(/4[.,\s]?200/u);

    const why = await ask("What keeps Brightwater from deciding on our care plan?");
    expect.soft(why).toMatch(/reference/iu);

    await ask(
      "Halden Studio wants a shop too, for 12,500 euros plus 300 a month. Please note that as a new deal. Ben takes care of it.",
    );
    const shop = (await list()).deals.find((it) => it.once === 1_250_000);
    expect.soft(shop).toMatchObject({
      company: { name: "Halden Studio" },
      monthly: 30_000,
      owner: { userId: ben.id },
      stage: { name: "Lead" },
    });

    await ask(
      "Northstar accepted our proposal in principle and we are negotiating now. We agreed on 22,000 instead of 24,000, and they sign by 12 February 2027.",
    );
    expect.soft(await named("Customer portal")).toMatchObject({
      stage: { name: "Negotiation" },
      once: 2_200_000,
      monthly: 180_000,
      closesOn: "2027-02-12",
    });

    const next = await ask("Which deal should close first, and whom do we talk to there?");
    expect.soft(next).toMatch(/Website relaunch/u);
    expect.soft(next).toMatch(/Kai/u);

    await ask(
      "Mia Voss from Brightwater, mia@brightwater.example, joins the talks about the care plan. Lea stays the main contact.",
    );
    const care = await named("Care plan");
    const { contacts } = await owner.ask(endpoints.deal, { workspaceId, dealId: care!.id }, null);
    expect.soft(contacts.map(({ name }) => name).toSorted()).toEqual(["Lea Brandt", "Mia Voss"]);
    expect.soft(care?.mainContact?.name).toBe("Lea Brandt");

    await ask("Ana is on holiday. Ben takes over the care plan and FOR-1.");
    expect.soft((await named("Care plan"))?.owner?.userId).toBe(ben.id);
    expect.soft((await named("Customer portal"))?.owner?.userId).toBe(ana.id);
    const issue = await owner.ask(api.issues.read, { workspaceId, number: "1" }, null);
    expect.soft(issue.assignee?.userId).toBe(ben.id);

    await ask("Is there anything open with a company called Lumo?");
    await ask("Brightwater came to us through Kai Moreno. Please note that on the care plan.");
    expect.soft(await named("Care plan")).toMatchObject({
      source: "referral",
      sentBy: { name: "Kai Moreno" },
    });

    await ask("We need a stage Contract between Proposal and Negotiation.");
    // It asks first, and nobody has answered yet.
    expect.soft((await list()).stages).toHaveLength(4);
    console.info(JSON.stringify(await list()));
  },
);
