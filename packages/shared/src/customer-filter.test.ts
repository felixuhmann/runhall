import { expect, it } from "vite-plus/test";
import type { CompanySummary, ContactSummary } from "./customer-contracts.ts";
import {
  companyHasWords,
  companyMatches,
  contactHasWords,
  contactMatches,
  customersInOrder,
  noCompanyFilter,
  noContactFilter,
} from "./customer-filter.ts";

const [jay, mira, support, paid] = ["jay", "mira", "support", "paid"];
const northstar: CompanySummary = {
  id: "northstar",
  name: "Café Northstar",
  website: "https://northstar.example/",
  domain: "northstar.example",
  about: "Maps for hikers",
  relationship: "customer",
  owner: { userId: jay, name: "Jay" },
  labels: [{ id: support, name: "Support" }],
  mainContact: { id: "ren", name: "Ren Ito" },
  contactCount: 1,
  dealCount: 0,
  lastContact: null,
  fields: {},
};
const ren: ContactSummary = {
  id: "ren",
  name: "Ren Ito",
  role: "Head of Product",
  company: { id: "northstar", name: "Northstar" },
  emails: ["ren@northstar.example"],
  phone: "+81 3 5550 0100",
  link: null,
  owner: null,
  doNotContact: true,
  lastContact: null,
  fields: {},
};

const companyFits = (filter: Partial<typeof noCompanyFilter>, me: string | null = mira) =>
  companyMatches(northstar, { ...noCompanyFilter, ...filter }, me);
const contactFits = (filter: Partial<typeof noContactFilter>, me: string | null = jay) =>
  contactMatches(ren, { ...noContactFilter, ...filter }, me);

it("fits a company when one value of each field fits", () => {
  expect(companyFits({})).toBe(true);
  expect(companyFits({ relationship: ["prospect", "customer"], label: [paid, support] })).toBe(
    true,
  );
  expect(companyFits({ relationship: ["prospect"], label: [support] })).toBe(false);
  expect(companyFits({ label: ["none"] })).toBe(false);
  expect(companyFits({ owner: [jay] })).toBe(true);
  expect(companyFits({ owner: ["me"] })).toBe(false);
  expect(companyFits({ owner: ["me"] }, jay)).toBe(true);
  expect(companyFits({ owner: ["none"] })).toBe(false);
});

it("fits a contact by its owner and by whether one may write to them", () => {
  expect(contactFits({})).toBe(true);
  expect(contactFits({ contact: ["never"], owner: ["none"] })).toBe(true);
  expect(contactFits({ contact: ["allowed"] })).toBe(false);
  expect(contactFits({ owner: ["me"] })).toBe(false);
  // Nobody is `me` for a public agent, and that is not the same as nobody owning it.
  expect(contactFits({ owner: ["me"] }, null)).toBe(false);
});

it("finds a customer by words in any order, without accents and capitals", () => {
  expect(companyHasWords(northstar, " ren CAFE ", [])).toBe(true);
  expect(companyHasWords(northstar, "hikers northstar.example", [])).toBe(true);
  expect(companyHasWords(northstar, "hikers kyoto", [])).toBe(false);
  expect(contactHasWords(ren, "product northstar", [])).toBe(true);
  expect(contactHasWords(ren, "REN@northstar.example", [])).toBe(true);
  expect(contactHasWords(ren, "lea", [])).toBe(false);
  expect(contactHasWords(ren, '"Ren Ito"', [])).toBe(true);
  expect(contactHasWords({ ...ren, name: "Ren O’Neil" }, "o'neil", [])).toBe(true);
});

it("puts the newest contact first, by name in one day, and those without one last", () => {
  const rows = [
    { name: "Atlas", lastContact: null },
    { name: "Bruno", lastContact: { kind: "email" as const, day: "2026-12-03" } },
    { name: "Halden", lastContact: { kind: "call" as const, day: "2026-12-28" } },
    { name: "Northstar", lastContact: { kind: "meeting" as const, day: "2026-12-28" } },
  ];
  const names = (order: "name" | "lastContact") =>
    customersInOrder(rows, order).map(({ name }) => name);
  expect(names("name")).toEqual(["Atlas", "Bruno", "Halden", "Northstar"]);
  expect(names("lastContact")).toEqual(["Halden", "Northstar", "Bruno", "Atlas"]);
});
