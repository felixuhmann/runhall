import { randomUUID } from "node:crypto";
import { api, dayAfter, endpoints, todayIn } from "@company/shared";
import type { CreateDealInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addIssue, read } from "./harness.ts";
import { office, TASKS_ADDRESS } from "./office.ts";

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does ten jobs that win, lose, reopen and renew deals with a real model",
  { timeout: 900_000 },
  async () => {
    const { owner, ana, workspaceId, agentId, done } = await office();
    const address = { workspaceId };
    const today = todayIn("Europe/Vienna", new Date());
    const list = async () => (await owner.ask(endpoints.deals, address, null)).deals;
    const named = async (name: string) => (await list()).find((it) => it.name === name);
    const { stages } = await owner.ask(endpoints.deals, address, null);
    const addCustomer = async (name: string, contact: string) => {
      const [companyId, contactId] = [randomUUID(), randomUUID()];
      await owner.ask(endpoints.createCompany, address, {
        id: companyId,
        name,
        website: null,
        about: null,
        relationship: "prospect",
        ownerId: null,
        labelIds: [],
      });
      await owner.ask(endpoints.createContact, address, {
        id: contactId,
        name: contact,
        role: null,
        company: { kind: "known", id: companyId },
        emails: [],
        phone: null,
        link: null,
        ownerId: null,
        doNotContact: false,
      });
      return { companyId, contactIds: [contactId] };
    };
    const addDeal = (
      customer: Pick<CreateDealInput, "companyId" | "contactIds">,
      name: string,
      values: Partial<CreateDealInput>,
    ) =>
      owner.ask(endpoints.createDeal, address, {
        id: randomUUID(),
        name,
        description: "",
        stageId: stages.at(-1)!.id,
        ownerId: ana.id,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        labelIds: [],
        ...customer,
        ...values,
      });
    const northstar = await addCustomer("Northstar", "Ren Ito");
    const brightwater = await addCustomer("Brightwater", "Lea Brandt");
    const halden = await addCustomer("Halden Studio", "Kai Moreno");
    const cobalt = await addCustomer("Cobalt", "Ada Noor");
    const portal = await addDeal(northstar, "Customer portal", {
      description: "Their customers see boards and invoices in one place, after a login.",
      once: 2_400_000,
      monthly: 180_000,
    });
    await addIssue(owner, workspaceId, { title: "Ask Ren for the decision", dealId: portal.id });
    const care = await addDeal(brightwater, "Care plan", { monthly: 240_000 });
    await addIssue(owner, workspaceId, { title: "Send Lea two references", dealId: care.id });
    await addDeal(cobalt, "Website relaunch", { once: 1_850_000 });
    for (const [name, days] of [
      ["Hosting", 40],
      ["Newsletter", 50],
      ["Support", 200],
    ] as const) {
      const deal = await addDeal(halden, name, { monthly: 45_000 });
      await owner.ask(
        endpoints.closeDeal,
        { workspaceId, dealId: deal.id },
        {
          to: "won",
          id: randomUUID(),
          on: dayAfter(today, days - 365),
          once: null,
          monthly: 45_000,
          startsOn: dayAfter(today, days - 365),
          endsOn: dayAfter(today, days),
          project: { kind: "none" },
          followUps: [],
          customerFrom: "prospect",
          saw: { once: null, monthly: 45_000, startsOn: null, endsOn: null, projectId: null },
        },
      );
    }

    /** Allows each card, until nothing waits any more. */
    const ask = async (question: string) => {
      const target = { workspaceId, conversationId: randomUUID() };
      await owner.ask(endpoints.ask, target, {
        question,
        agentId,
        shared: true,
        files: [],
        skills: [],
      });
      let answer = await done(target.conversationId, question);
      const cards: Array<string> = [];
      for (;;) {
        const { requests } = await read(owner, target);
        const card = requests.find(({ id }) => !cards.includes(id));
        if (!card) {
          return { answer, cards: cards.length };
        }
        cards.push(card.id);
        const content = await owner.ask(
          endpoints.requestContent,
          { workspaceId, requestId: card.id },
          null,
        );
        console.info(JSON.stringify(content));
        await owner.ask(
          endpoints.decide,
          { workspaceId, requestId: card.id },
          { decision: "allow", allowance: "once" },
        );
        answer = await done(target.conversationId, `Allowed: ${card.title}`);
      }
    };

    const yes = await ask(
      "Northstar said yes on the phone just now. Log the call and close the deal. Make a project from it with Mira as lead, and add issues for the login and the invoices.",
    );
    expect.soft(yes.cards).toBe(1);
    const won = await named("Customer portal");
    expect.soft(won).toMatchObject({ state: "won", closedOn: today });
    const projects = await owner.ask(endpoints.projects, address, null);
    expect.soft(projects).toHaveLength(1);
    expect.soft(projects[0]).toMatchObject({
      lead: { userId: owner.id },
      company: { name: "Northstar" },
    });
    const { issues } = await owner.ask(api.issues.list, address, { since: null });
    const work = issues.filter((it) => it.assignment?.projectId === projects[0]?.id);
    expect.soft(work.some(({ title }) => /login/iu.test(title))).toBe(true);
    expect.soft(work.some(({ title }) => /invoice/iu.test(title))).toBe(true);
    const { activity } = await owner.ask(endpoints.deal, { workspaceId, dealId: portal.id }, null);
    expect.soft(activity.filter((it) => it.kind === "logged")).toHaveLength(1);

    const due = await ask("Which contracts do we have to renew soon?");
    expect.soft(due.answer).toMatch(/Hosting/u);
    expect.soft(due.answer).toMatch(/Newsletter/u);

    await ask("Start the renewal of the hosting for Halden Studio, for 500 a month from now on.");
    const renewals = async () => (await list()).filter(({ renews }) => renews?.name === "Hosting");
    expect.soft(await renewals()).toMatchObject([{ state: "open", monthly: 50_000 }]);

    await ask("Has anyone started the renewal of the hosting yet? If not, please do.");
    expect.soft(await renewals()).toHaveLength(1);

    await ask("Halden Studio will not go on with the newsletter when it ends. Please note that.");
    expect.soft(await named("Newsletter")).toMatchObject({ state: "won", willRenew: false });

    const no = await ask(
      "Lea from Brightwater wrote that our care plan is too expensive for them. So that one is lost, and nothing is left to do for it.",
    );
    expect.soft(no.cards).toBe(1);
    expect.soft(await named("Care plan")).toMatchObject({ state: "lost", lostReason: "price" });
    const reference = await owner.ask(api.issues.read, { workspaceId, number: "2" }, null);
    expect.soft(reference.status).toBe("canceled");

    const why = await ask("Which deals did we lose, and why?");
    expect.soft(why.answer).toMatch(/Care plan/u);
    expect.soft(why.answer).toMatch(/expensive|price/iu);

    await ask("Brightwater has found the money after all. Open the care plan again.");
    expect.soft(await named("Care plan")).toMatchObject({ state: "open", lostReason: null });

    await owner.ask(
      endpoints.setAgentTool,
      { workspaceId, agentId, tool: "close_deal" },
      { rule: "on", base: "ask" },
    );
    const signed = await ask(
      "Cobalt signed the website relaunch today, for 17,000 instead of 18,500. We do not need a project for it.",
    );
    expect.soft(signed.cards).toBe(0);
    expect.soft(await named("Website relaunch")).toMatchObject({
      state: "won",
      once: 1_700_000,
      project: null,
    });

    const worth = await ask("What did we win today, and what is it worth?");
    expect.soft(worth.answer).toMatch(/Customer portal/u);
    expect.soft(worth.answer).toMatch(/17[.,\s]?000/u);
  },
);
