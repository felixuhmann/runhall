import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { LogActivityInput, SalesMatch } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { calls, owner, team } from "./cards.ts";
import { found, person, unrestricted, untilRead, untilRun } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;

beforeAll(async () => {
  ana = await person("Ana");
});

const ABOUT = "Rents out refrigerated vans to florists in Graz.";
const OFFER = "They want to order without phoning us, on the web.";
const HESITATES = "Their board fears the yearly fee is too high for them.";
/** They have none of the words, so only the meaning finds it. */
const OFFER_ASKED = "A shop where the client buys online";
const HESITATES_ASKED = "Who thinks that we are too expensive?";

/** Two companies. Brightwater has a contact and a deal. */
async function sales(who = ana, at?: string) {
  const workspaceId = at ?? (await found(who));
  const address = { workspaceId };
  const addCompany = async (name: string, about: string | null) => {
    const id = randomUUID();
    await who.ask(endpoints.createCompany, address, {
      id,
      name,
      website: `https://${name.toLowerCase()}.example`,
      about,
      relationship: "prospect",
      ownerId: null,
      labelIds: [],
    });
    return id;
  };
  const companyId = await addCompany("Brightwater", ABOUT);
  await addCompany("Kiesel", null);
  const contactId = randomUUID();
  await who.ask(endpoints.createContact, address, {
    id: contactId,
    name: "Ren Ito",
    role: "Head of operations",
    company: { kind: "known", id: companyId },
    emails: ["ren@brightwater.example"],
    phone: "+43 316 550 210",
    link: null,
    ownerId: null,
    doNotContact: false,
  });
  const { stages } = await who.ask(endpoints.deals, address, null);
  const dealId = randomUUID();
  await who.ask(endpoints.createDeal, address, {
    id: dealId,
    name: "Customer portal",
    description: OFFER,
    companyId,
    stageId: stages[0]?.id ?? "",
    ownerId: null,
    once: 12_850_000,
    monthly: null,
    closesOn: null,
    source: null,
    sentById: null,
    contactIds: [contactId],
    labelIds: [],
  });
  const log = async (body: string, about = { kind: "deal" as "deal" | "company", id: dealId }) => {
    const id = randomUUID();
    const call: LogActivityInput = {
      kind: "call",
      id,
      about,
      day: "2026-12-03",
      contactIds: [],
      body,
    };
    await who.ask(endpoints.logActivity, address, call);
    return id;
  };
  const search = async (query: string) => {
    const all = await who.ask(endpoints.search, address, { query });
    return [...all.companies, ...all.contacts, ...all.deals];
  };
  const names = async (query: string) => (await search(query)).map(({ name }) => name);
  return { workspaceId, companyId, contactId, dealId, log, search, names };
}
const words = ({ snippet }: Pick<SalesMatch, "snippet">) =>
  snippet.map(({ text }) => text).join("");

describe.concurrent("search in Sales", () => {
  it("finds a company, a contact and a deal by their words at once, each with its company", async () => {
    const { companyId, contactId, dealId, search, names } = await sales();
    const company = { id: companyId, name: "Brightwater" };
    // Others can fit by their meaning, as soon as it is read.
    await expect(search("florists")).resolves.toContainEqual(
      expect.objectContaining({ ...company, kind: "company", company: null }),
    );
    const deal = (await search("phoning")).find(({ kind }) => kind === "deal");
    expect(deal).toMatchObject({ id: dealId, name: "Customer portal", company });
    expect(deal?.snippet).toContainEqual({ text: "phoning", hit: true });
    for (const query of ["Ren Ito", "operations", "ren@brightwater.example", "550"]) {
      await expect(search(query)).resolves.toContainEqual(
        expect.objectContaining({ kind: "contact", id: contactId, company }),
      );
    }
    // The company brings its contacts and deals.
    await expect(names("brightwater")).resolves.toEqual(
      expect.arrayContaining(["Brightwater", "Ren Ito", "Customer portal"]),
    );
    await expect(names("kiesel.example")).resolves.toContain("Kiesel");
  });

  it("finds them by what they mean, also in a call and a comment", async () => {
    const { workspaceId, companyId, dealId, log, search, names } = await sales();
    await log(HESITATES);
    await ana.ask(
      endpoints.logActivity,
      { workspaceId },
      {
        kind: "comment",
        id: randomUUID(),
        about: { kind: "company", id: companyId },
        parentId: null,
        body: `<person:${ana.id}>, they moved into the old brewery.`,
      },
    );
    // Names of people are those of now, in the words that show why it fits.
    const moved = (await search("brewery")).find(({ id }) => id === companyId);
    expect(words(moved!)).toContain("@Ana, they moved into the old brewery.");
    expect((await search("yearly fee")).map(({ id }) => id)).toContain(dealId);
    await untilRead();
    for (const query of [OFFER_ASKED, HESITATES_ASKED, "Kundenportal"]) {
      expect((await names(query))[0]).toBe("Customer portal");
    }
    const [asked] = await search(HESITATES_ASKED);
    expect(words(asked!)).toContain("Their board fears");
  });

  it("follows new names, changed words and deleted ones at once", async () => {
    const { workspaceId, companyId, log, names } = await sales();
    const activityId = await log(HESITATES);
    await untilRead();
    await ana.ask(
      endpoints.changeCompany,
      { workspaceId, companyId },
      { property: "name", from: "Brightwater", to: "Okapi" },
    );
    await expect(names("okapi")).resolves.toEqual(
      expect.arrayContaining(["Okapi", "Ren Ito", "Customer portal"]),
    );
    await ana.ask(
      endpoints.changeActivity,
      { workspaceId, activityId },
      { kind: "logged", day: "2026-12-03", contactIds: [], body: "Wants a pilot." },
    );
    for (const query of ["yearly fee", HESITATES_ASKED]) {
      await expect(names(query)).resolves.not.toContain("Customer portal");
    }
    await expect(names("pilot")).resolves.toContain("Customer portal");
    await ana.ask(endpoints.deleteActivity, { workspaceId, activityId }, null);
    await expect(names("pilot")).resolves.not.toContain("Customer portal");
    await expect(names("phoning")).resolves.toContain("Customer portal");
  });

  it("finds nothing of one in Trash until it is back, and nothing is left after the purge", async () => {
    const { workspaceId, companyId, contactId, dealId, log, names } = await sales();
    await log(HESITATES);
    await untilRead();
    const deal = { workspaceId, dealId };
    const queries = ["phoning", "yearly fee", OFFER_ASKED];
    await ana.ask(endpoints.trashDeal, deal, null);
    for (const query of queries) {
      await expect(names(query)).resolves.not.toContain("Customer portal");
    }
    await ana.ask(endpoints.restoreDeal, deal, null);
    for (const query of queries) {
      await expect(names(query)).resolves.toContain("Customer portal");
    }
    // A company in Trash is no company of a contact.
    await ana.ask(endpoints.trashDeal, deal, null);
    await ana.ask(endpoints.trashContact, { workspaceId, contactId }, null);
    await ana.ask(endpoints.trashCompany, { workspaceId, companyId }, null);
    await expect(names("brightwater")).resolves.not.toContain("Brightwater");
    const left = () =>
      unrestricted(async (tx) => {
        const trashedAt = new Date(Date.now() - 31 * 86_400_000);
        const where = { workspaceId, trashedAt: { not: null } };
        await tx.deal.updateMany({ where, data: { trashedAt } });
        await tx.contact.updateMany({ where, data: { trashedAt } });
        await tx.company.updateMany({ where, data: { trashedAt } });
        await tx.$executeRaw`SELECT purge_expired_customers(), purge_words()`;
        return {
          passages: (await tx.passage.findMany({ where: { workspaceId, pageId: null } })).map(
            ({ heading }) => heading,
          ),
          words: await tx.word.count({
            where: { workspaceId, word: { in: ["florists", "fears"] } },
          }),
        };
      });
    await expect(left()).resolves.toEqual({ passages: ["Kiesel · kiesel.example"], words: 0 });
  });

  it("shows nothing of another workspace", async () => {
    const { dealId } = await sales();
    const other = await sales();
    const all = await Promise.all(["phoning", "brightwater"].map(other.search));
    expect(all.flat().map(({ id }) => id)).not.toContain(dealId);
    expect(all.flat().length).toBeGreaterThan(0);
  });
});

it("gives an agent companies, contacts and deals with the pages, and shows where it looked", async () => {
  const { workspaceId, ask } = await team();
  const { companyId, dealId, log } = await sales(owner, workspaceId);
  await log(HESITATES);
  await untilRead();
  const question = calls({ name: "search_pages", input: { query: HESITATES_ASKED } });
  const target = await ask(question);
  const { events } = await untilRun(owner, target, "complete");
  const [step] = events.filter(({ kind }) => kind === "step");
  const { results } = await owner.ask(
    endpoints.stepResults,
    { ...target, position: String(step?.position) },
    null,
  );
  expect(results[0]).toContain(`- [Customer portal · Brightwater](deal:${dealId}) ${HESITATES}`);
  expect(results[0]).not.toContain(companyId);
  expect(JSON.stringify(events)).toContain(`"inSales":1`);
});
