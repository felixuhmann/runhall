import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { ActivityTarget, CreateDealInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addPage } from "./harness.ts";
import { office, TASKS_ADDRESS } from "./office.ts";

const link = ({ kind, id }: { kind: string; id: string }) => `${kind}:${id}`;

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does ten jobs with search, links and mentions in Sales with a real model",
  { timeout: 900_000 },
  async () => {
    const { owner, ana, workspaceId, agentId, ask, done } = await office();
    const address = { workspaceId };
    const { stages } = await owner.ask(endpoints.deals, address, null);
    const addCustomer = async (
      name: string,
      contact: { name: string; role: string | null },
      deal: Pick<CreateDealInput, "name" | "description" | "once" | "closesOn"> & { stage: string },
    ) => {
      const [companyId, contactId, dealId] = [randomUUID(), randomUUID(), randomUUID()];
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
        ...contact,
        company: { kind: "known", id: companyId },
        emails: [],
        phone: null,
        link: null,
        ownerId: null,
        doNotContact: false,
      });
      const { stage, ...rest } = deal;
      await owner.ask(endpoints.createDeal, address, {
        id: dealId,
        ...rest,
        companyId,
        contactIds: [contactId],
        stageId: stages.find((it) => it.name === stage)!.id,
        ownerId: ana.id,
        monthly: null,
        source: null,
        sentById: null,
        labelIds: [],
      });
      return {
        company: { kind: "company", id: companyId } as const,
        contact: { kind: "contact", id: contactId } as const,
        deal: { kind: "deal", id: dealId } as const,
      };
    };
    const northstar = await addCustomer(
      "Northstar",
      { name: "Ren Ito", role: "Head of procurement" },
      {
        name: "Customer portal",
        description: "A portal where their clients see orders and invoices.",
        once: 12_850_000,
        closesOn: "2027-01-22",
        stage: "Negotiation",
      },
    );
    const brightwater = await addCustomer(
      "Brightwater",
      { name: "Lea Brandt", role: null },
      { name: "Care plan", description: "", once: null, closesOn: null, stage: "Proposal" },
    );
    const halden = await addCustomer(
      "Halden Studio",
      { name: "Kai Moreno", role: "Owner" },
      {
        name: "Website relaunch",
        description: "",
        once: 1_850_000,
        closesOn: null,
        stage: "Qualified",
      },
    );
    const call = (about: ActivityTarget, contactId: string, body: string) =>
      owner.ask(api.salesActivity.log, address, {
        kind: "call",
        id: randomUUID(),
        about,
        day: "2026-12-14",
        contactIds: [contactId],
        body,
      });
    await call(
      brightwater.deal,
      brightwater.contact.id,
      "Lea likes it, but her board fears that the yearly fee is too high for a company of 12 people.",
    );
    await call(
      northstar.deal,
      northstar.contact.id,
      "Ren wants two references from other wholesalers before he signs. We promised them for this week.",
    );
    const comment = (about: ActivityTarget, body: string) =>
      owner.ask(api.salesActivity.log, address, {
        kind: "comment",
        id: randomUUID(),
        about,
        parentId: null,
        body,
      });
    await comment(halden.company, "They only take suppliers that keep all data inside the EU.");
    await addPage(owner, workspaceId, {
      title: "Opening hours of the office",
      body: "We are there from 9 to 17. The portal of the building opens with your badge.",
    });

    const hesitates = await ask("Why does Brightwater hesitate?");
    expect.soft(hesitates).toMatch(/fee|cost|price|expensive/iu);
    expect.soft(hesitates).toContain(link(brightwater.deal));

    const portal = await ask("How is the portal going?");
    expect.soft(portal).toContain(link(northstar.deal));
    expect.soft(portal).toMatch(/reference/iu);

    const dear = await ask("Wem sind wir zu teuer?");
    expect.soft(dear).toMatch(new RegExp(`${brightwater.deal.id}|${brightwater.company.id}`, "u"));

    const privacy = await ask("Which customers care about where their data is stored?");
    expect.soft(privacy).toContain(link(halden.company));

    const buyer = await ask("Who decides about buying at Northstar?");
    expect.soft(buyer).toContain(link(northstar.contact));

    // Work on a deal and on a company, in one thread each.
    const on = async ({ kind, id }: ActivityTarget, words: string) => {
      await comment({ kind, id }, `<agent:${agentId}> ${words}`);
      const shown = () =>
        kind === "deal"
          ? owner.ask(endpoints.deal, { workspaceId, dealId: id }, null)
          : owner.ask(endpoints.company, { workspaceId, companyId: id }, null);
      const { threads } = await shown();
      expect.soft(threads).toHaveLength(1);
      await done(threads[0]!.id, words);
      const { activity } = await shown();
      // It mostly replies to the comment that names it.
      return activity
        .flatMap((line) => (line.kind === "comment" ? [line, ...line.replies] : []))
        .flatMap(({ by, body }) => (by.name === "Office" ? [body ?? ""] : []));
    };
    const next = await on(northstar.deal, "what is the next thing we owe them?");
    expect.soft(next).toHaveLength(1);
    expect.soft(next[0]).toMatch(/reference/iu);

    const later = await on(
      northstar.deal,
      "they need more time. Please move the closing day to 5 February 2027.",
    );
    expect.soft(later).toHaveLength(2);
    const { closesOn } = await owner.ask(
      endpoints.deal,
      { workspaceId, dealId: northstar.deal.id },
      null,
    );
    expect.soft(closesOn).toBe("2027-02-05");

    await on(
      halden.company,
      "I spoke to Kai on the phone on 22 December 2026. They want to start in February. Please write that down as a call.",
    );
    const { lastContact } = await owner.ask(
      endpoints.company,
      { workspaceId, companyId: halden.company.id },
      null,
    );
    expect.soft(lastContact).toMatchObject({ kind: "call", day: "2026-12-22" });

    await ask("Write a short page called “Portal handover” with all we know about the portal.");
    const { pages } = await owner.ask(api.search.find, address, { query: "Portal handover" });
    const { body } = await owner.ask(endpoints.page, { workspaceId, pageId: pages[0]!.id }, null);
    console.info(JSON.stringify(body));
    expect.soft(body).toContain(link(northstar.deal));

    const nothing = await ask("Which discount did we promise Lumo?");
    expect.soft(nothing).not.toMatch(/\d+ ?%/u);
  },
);
