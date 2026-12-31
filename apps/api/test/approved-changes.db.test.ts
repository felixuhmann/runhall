import { randomUUID } from "node:crypto";
import { api, todayIn } from "@company/shared";
import type {
  ChangeCompanyInput,
  ChangeContactInput,
  ChangeDealInput,
  CreateDealInput,
} from "@company/shared";
import { expect, it } from "vite-plus/test";
import { allow, calls, onlyCard, owner, team } from "./cards.ts";
import { join, person, unrestricted, untilRun } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const changeDeal = (id: string, input: object): Call => ({
  name: "change_deal",
  input: { id, ...input },
});
const changeCustomer = (kind: "company" | "contact", id: string, change: object): Call => ({
  name: "change_customer",
  input: { kind, id, change },
});

/** A workspace that has two of each name, so that a card says the same about either. */
async function desk() {
  const { workspaceId, agentId, setRule } = await team();
  for (const tool of ["change_deal", "change_customer", "create_deal", "import_customers"]) {
    await setRule("ask", "on", agentId, tool);
  }
  const at = { workspaceId };
  const company = async (name: string, ownerId: string | null = null) => {
    const none = { website: null, about: null, relationship: "prospect" as const, labelIds: [] };
    const { id } = await owner.ask(api.companies.create, at, {
      ...none,
      id: randomUUID(),
      name,
      ownerId,
    });
    return id;
  };
  const contact = async (name: string, companyId: string | null = null) => {
    const { id } = await owner.ask(api.contacts.create, at, {
      id: randomUUID(),
      name,
      role: null,
      company: companyId === null ? { kind: "none" } : { kind: "known", id: companyId },
      emails: [],
      phone: null,
      link: null,
      ownerId: null,
      doNotContact: false,
    });
    return id;
  };
  const project = async (name: string) => {
    const { id } = await owner.ask(api.projects.create, at, {
      id: randomUUID(),
      name,
      summary: null,
      leadId: null,
      status: "backlog",
      startOn: null,
      targetOn: null,
      companyId: null,
    });
    return id;
  };
  const { stages } = await owner.ask(api.deals.list, at, null);
  const deal = async (input: Partial<CreateDealInput> & { companyId: string }) => {
    const { id } = await owner.ask(api.deals.create, at, {
      id: randomUUID(),
      name: "Customer portal",
      description: "",
      stageId: stages[0]!.id,
      ownerId: null,
      once: null,
      monthly: null,
      closesOn: null,
      source: null,
      sentById: null,
      contactIds: [],
      labelIds: [],
      ...input,
    });
    return id;
  };
  return {
    workspaceId,
    ask: async ({ call, file }: Case) => {
      const target = { ...at, conversationId: randomUUID() };
      const files = file ? [(await owner.upload(workspaceId, file.name, file.text)).id] : [];
      await owner.ask(api.conversations.ask, target, {
        question: calls(call),
        agentId,
        shared: true,
        files,
        skills: [],
      });
      return target;
    },
    company,
    contact,
    project,
    deal,
    setDeal: (dealId: string, input: ChangeDealInput) =>
      owner.ask(api.deals.change, { ...at, dealId }, input),
    setCompany: (companyId: string, input: ChangeCompanyInput) =>
      owner.ask(api.companies.change, { ...at, companyId }, input),
    setContact: (contactId: string, input: ChangeContactInput) =>
      owner.ask(api.contacts.change, { ...at, contactId }, input),
  };
}
type Desk = Awaited<ReturnType<typeof desk>>;
let shared: Promise<Desk> | undefined;

/** What an agent asks for, and how what the card names becomes another one of its name. */
interface Case {
  call: Call;
  file?: { name: string; text: string };
  swap: () => Promise<object | null>;
}
const CASES: Record<string, (its: Desk) => Promise<Case>> = {
  "the contact who sent a deal": async ({ company, contact, deal, setDeal }) => {
    const [ren, namesake] = [await contact("Ren Ito"), await contact("Ren Ito")];
    const id = await deal({ companyId: await company("Northstar"), sentById: ren });
    return {
      call: changeDeal(id, { sentBy: null }),
      swap: () => setDeal(id, { property: "sentBy", from: ren, to: namesake }),
    };
  },
  "the main contact of a deal": async ({ company, contact, deal, setDeal }) => {
    const [ren, namesake] = [await contact("Ren Ito"), await contact("Ren Ito")];
    const id = await deal({ companyId: await company("Northstar"), contactIds: [ren] });
    await setDeal(id, { property: "mainContact", from: ren, to: null });
    await setDeal(id, { property: "mainContact", from: null, to: ren });
    return {
      call: changeDeal(id, { mainContact: null }),
      swap: () => setDeal(id, { property: "mainContact", from: ren, to: namesake }),
    };
  },
  "the customer of a deal": async ({ company, deal, setDeal }) => {
    const [northstar, namesake] = [await company("Northstar"), await company("Northstar")];
    const id = await deal({ companyId: northstar });
    return {
      call: changeDeal(id, { customer: await company("Harbor") }),
      swap: () => setDeal(id, { property: "company", from: northstar, to: namesake }),
    };
  },
  "the project of a deal": async ({ company, project, deal, setDeal }) => {
    const [portal, namesake] = [await project("Portal"), await project("Portal")];
    const id = await deal({ companyId: await company("Northstar") });
    await setDeal(id, { property: "project", from: null, to: portal });
    return {
      call: changeDeal(id, { project: null }),
      swap: () => setDeal(id, { property: "project", from: portal, to: namesake }),
    };
  },
  "the one of two contacts who takes part in a deal": async (its) => {
    const { company, contact, deal, setDeal } = its;
    const [ren, namesake] = [await contact("Ren Ito"), await contact("Ren Ito")];
    const id = await deal({ companyId: await company("Northstar") });
    await setDeal(id, { property: "contact", contactId: ren, isOn: true });
    return {
      call: changeDeal(id, { removeContacts: [ren, namesake] }),
      swap: async () => {
        await setDeal(id, { property: "contact", contactId: ren, isOn: false });
        return setDeal(id, { property: "contact", contactId: namesake, isOn: true });
      },
    };
  },
  "the company of a contact": async ({ company, contact, setContact }) => {
    const [northstar, namesake] = [await company("Northstar"), await company("Northstar")];
    const ren = await contact("Ren Ito", northstar);
    return {
      call: changeCustomer("contact", ren, { property: "company", to: await company("Harbor") }),
      swap: () => setContact(ren, { property: "company", from: northstar, to: namesake }),
    };
  },
  "the main contact of a company": async ({ company, contact, setCompany }) => {
    const northstar = await company("Northstar");
    const [ren, namesake] = [
      await contact("Ren Ito", northstar),
      await contact("Ren Ito", northstar),
    ];
    await setCompany(northstar, { property: "mainContact", from: null, to: ren });
    return {
      call: changeCustomer("company", northstar, { property: "mainContact", to: null }),
      swap: () => setCompany(northstar, { property: "mainContact", from: ren, to: namesake }),
    };
  },
  "the company that becomes a customer with a won deal": async ({ company, deal, setDeal }) => {
    const [northstar, namesake] = [await company("Northstar"), await company("Northstar")];
    const id = await deal({ companyId: northstar });
    return {
      call: { name: "close_deal", input: { id, to: "won", project: { name: "Portal" } } },
      swap: () => setDeal(id, { property: "company", from: northstar, to: namesake }),
    };
  },
  "the owner whom a merge passes on": async ({ workspaceId, company, setCompany }) => {
    const [kim, namesake] = [await person("Kim"), await person("Kim")];
    await join(owner, workspaceId, kim);
    await join(owner, workspaceId, namesake);
    const [stays, other] = [await company("Kestrel"), await company("Kestrel Health", kim.id)];
    return {
      call: { name: "merge_customers", input: { kind: "company", stays, other } },
      swap: () => setCompany(other, { property: "owner", from: kim.id, to: namesake.id }),
    };
  },
  "the company that a merge passes on": async ({ company, contact, setContact }) => {
    const [northstar, namesake] = [await company("Northstar"), await company("Northstar")];
    const [stays, other] = [await contact("Ren Ito"), await contact("R. Ito", northstar)];
    return {
      call: { name: "merge_customers", input: { kind: "contact", stays, other } },
      swap: () => setContact(other, { property: "company", from: northstar, to: namesake }),
    };
  },
  "the project that a renewal carries on": async (its) => {
    const { workspaceId, company, project, deal, setDeal } = its;
    const [portal, namesake] = [await project("Portal"), await project("Portal")];
    const id = await deal({ companyId: await company("Northstar") });
    const today = todayIn("UTC", new Date());
    await owner.ask(
      api.deals.close,
      { workspaceId, dealId: id },
      {
        to: "won",
        id: randomUUID(),
        on: today,
        once: null,
        monthly: null,
        startsOn: null,
        endsOn: "2999-01-31",
        project: { kind: "known", id: portal, withLinks: false },
        followUps: [],
        customerFrom: null,
        saw: { once: null, monthly: null, startsOn: null, endsOn: null, projectId: null },
      },
    );
    return {
      call: { name: "create_deal", input: { renews: id } },
      swap: () => setDeal(id, { property: "project", from: portal, to: namesake }),
    };
  },
  "the stage that a word of a file means": async ({ workspaceId }) => ({
    file: { name: "Deals.csv", text: `Name,Company,Stage\n${randomUUID()},Kestrel,Hot` },
    call: {
      name: "import_customers",
      input: {
        action: {
          what: "import",
          file: "Deals.csv",
          kind: "deal",
          stages: [{ inFile: "Hot", stage: "Lead" }],
        },
      },
    },
    swap: () =>
      owner.ask(
        api.salesFields.changeSettings,
        { workspaceId },
        { change: "addStage", id: randomUUID(), name: "Hot" },
      ),
  }),
};

// One after the other in one workspace, because each asks an agent twice.
it.each(Object.entries(CASES))(
  "an approved call runs once, and not when another one of the same name is now %s",
  async (_, prepare) => {
    shared ??= desk();
    const its = await shared;
    const { workspaceId, ask } = its;
    const outcomeOf = async (isSwapped: boolean) => {
      const asked = await prepare(its);
      const target = await ask(asked);
      const card = await onlyCard(target);
      if (isSwapped) {
        await asked.swap();
      }
      await allow(owner, target, card);
      await untilRun(owner, target, "complete");
      const { conversationId } = target;
      return unrestricted((tx) =>
        tx.request.findMany({ where: { workspaceId, conversationId }, select: { isDone: true } }),
      );
    };
    await expect(outcomeOf(false)).resolves.toEqual([{ isDone: true }]);
    await expect(outcomeOf(true)).resolves.toEqual([{ isDone: false }]);
  },
);
