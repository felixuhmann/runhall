import { expect, it } from "vite-plus/test";
import { changeSalesSettingsInput, createDealInput, formatValue } from "./deal-contracts.ts";
import type { DealSummary } from "./deal-contracts.ts";
import {
  dealHasWords,
  dealsByStage,
  dealsInOrder,
  noDealFilter,
  sumOfDeals,
} from "./deal-filter.ts";
import type { DealFilter } from "./deal-filter.ts";

const [jay, mira] = ["jay", "mira"];
const [lead, proposal] = [
  { id: "lead", name: "Lead" },
  { id: "proposal", name: "Proposal" },
];
const deal = (name: string, values: Partial<DealSummary> = {}): DealSummary => ({
  id: name,
  name,
  company: { id: "northstar", name: "Northstar" },
  stage: lead,
  owner: null,
  once: null,
  monthly: null,
  closesOn: null,
  source: null,
  sentBy: null,
  mainContact: null,
  labels: [],
  lastContact: null,
  fields: {},
  ...values,
});
const portal = deal("Customer portal", {
  owner: { userId: jay, name: "Jay" },
  stage: proposal,
  once: 2_400_000,
  monthly: 180_000,
  closesOn: "2027-01-29",
  source: "referral",
  sentBy: { id: "kai", name: "Kai Brandt" },
  labels: [{ id: "app", name: "App" }],
});
const website = deal("Website", { once: 4_000_000, closesOn: "2027-01-04" });
const audit = deal("Audit", { owner: { userId: mira, name: "Mira" }, closesOn: "2027-02-01" });
const care = deal("Care plan");
const all = [website, care, portal, audit];

const today = "2027-01-05";
const names = (filter: Partial<DealFilter>, me: string | null = jay) =>
  dealsInOrder(all, [{ ...noDealFilter, ...filter }], "name", { me, today }).map(
    ({ name }) => name,
  );

it("fits a deal when one value of each field fits", () => {
  expect(names({})).toEqual(["Audit", "Care plan", "Customer portal", "Website"]);
  expect(names({ owner: ["me"] })).toEqual(["Customer portal"]);
  expect(names({ owner: ["me"] }, null)).toEqual([]);
  expect(names({ owner: ["none", mira] })).toEqual(["Audit", "Care plan", "Website"]);
  expect(names({ stage: ["proposal"], source: ["referral"], label: ["app"] })).toEqual([
    "Customer portal",
  ]);
  expect(names({ stage: ["proposal"], source: ["none"] })).toEqual([]);
  expect(names({ source: ["none"], label: ["none"] })).toEqual(["Audit", "Care plan", "Website"]);
  expect(names({ company: ["halden"] })).toEqual([]);
});

it("knows what is overdue and what closes this month", () => {
  expect(names({ closes: ["overdue"] })).toEqual(["Website"]);
  expect(names({ closes: ["month"] })).toEqual(["Customer portal", "Website"]);
  expect(names({ closes: ["none"] })).toEqual(["Care plan"]);
});

const inOrder = (order: "closes" | "value") =>
  dealsInOrder(all, [], order, { me: null, today }).map(({ name }) => name);
it("orders by closing day and by what the first year brings, and then by name", () => {
  expect(inOrder("closes")).toEqual(["Website", "Customer portal", "Audit", "Care plan"]);
  // 24,000 and twelve times 1,800 are more than 40,000.
  expect(inOrder("value")).toEqual(["Customer portal", "Website", "Audit", "Care plan"]);
});

const board = (filter: Partial<DealFilter>) =>
  dealsByStage([portal], [lead, proposal], [{ ...noDealFilter, ...filter }]).map(
    ({ stage, deals }) => [stage.name, deals.length],
  );
it("keeps empty stages on the board, unless a filter leaves them out", () => {
  expect(board({})).toEqual([
    ["Lead", 0],
    ["Proposal", 1],
  ]);
  expect(board({ stage: ["proposal"] })).toEqual([["Proposal", 1]]);
});

it("adds up what is paid once and each month on their own", () => {
  expect(sumOfDeals(all)).toEqual({ once: 6_400_000, monthly: 180_000 });
  expect(sumOfDeals([])).toEqual({ once: 0, monthly: 0 });
});

it("says a value in words", () => {
  expect(formatValue(portal, "EUR")).toBe("€24,000 + €1,800 a month");
  expect(formatValue({ once: null, monthly: 9950 }, "USD")).toBe("$99.50 a month");
  expect(formatValue(care, "EUR")).toBe("No value yet");
});

it("finds a deal by its customer and whoever sent it", () => {
  expect(dealHasWords(portal, "northstar KAI portal", [])).toBe(true);
  expect(dealHasWords(portal, "halden", [])).toBe(false);
});

it("takes amounts in whole hundredths above 0", () => {
  const { once } = createDealInput.shape;
  expect(once.safeParse(150).success).toBe(true);
  expect(once.safeParse(null).success).toBe(true);
  expect(once.safeParse(0).success).toBe(false);
  expect(once.safeParse(1.5).success).toBe(false);
});

const add = (name: string) =>
  changeSalesSettingsInput.safeParse({
    change: "addStage",
    id: "019b9d0a-0000-7000-8000-000000000001",
    name,
  }).success;
it("has no stage called Won or Lost", () => {
  expect(add("Contract sent")).toBe(true);
  expect(add(" won ")).toBe(false);
  expect(add("LOST")).toBe(false);
});
