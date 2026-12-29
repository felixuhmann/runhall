import { expect, it } from "vite-plus/test";
import { dealState } from "./closing-contracts.ts";
import { changeSalesSettingsInput, createDealInput, formatValue } from "./deal-contracts.ts";
import type { DealSummary } from "./deal-contracts.ts";
import {
  dealHasWords,
  dealsByStage,
  dealsInOrder,
  noDealFilter,
  sumOfDeals,
} from "./deal-filter.ts";
import type { DealFilter, DealOrder } from "./deal-filter.ts";
import type { IssueSummary } from "./issue-contracts.ts";
import { followUpsIn } from "./issue-filter.ts";
import { renewalName, renewalOf, toRenew } from "./renewal.ts";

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
  state: "open",
  closedOn: null,
  lostReason: null,
  lostNote: null,
  startsOn: null,
  endsOn: null,
  project: null,
  renews: null,
  renewal: null,
  willRenew: true,
  addedOn: "2026-12-01",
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
const followUp = (number: number, dealId: string, dueOn: string | null): IssueSummary => ({
  id: `id-${number}`,
  number,
  title: "Call",
  status: "todo",
  priority: "none",
  assignee: null,
  agentId: null,
  dueOn,
  labelIds: [],
  assignment: null,
  dealId,
  companyId: null,
  parent: null,
  pointsTo: [],
  position: null,
});
const followUps = followUpsIn([
  followUp(4, "Website", "2027-01-20"),
  followUp(3, "Website", "2027-01-06"),
  followUp(2, "Customer portal", "2027-01-04"),
  followUp(1, "Audit", null),
]);
const names = (filter: Partial<DealFilter>, me: string | null = jay) =>
  dealsInOrder(all, [{ ...noDealFilter, ...filter }], "name", { me, today, followUps }).map(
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

it("finds deals without a follow-up and those with a late one", () => {
  expect(names({ followUp: ["none"] })).toEqual(["Care plan"]);
  expect(names({ followUp: ["overdue"] })).toEqual(["Customer portal"]);
  expect(names({ followUp: ["overdue", "none"], owner: ["me"] })).toEqual(["Customer portal"]);
});

const inOrder = (order: DealOrder) =>
  dealsInOrder(all, [], order, { me: null, today, followUps }).map(({ name }) => name);
it("orders by closing day and by what the first year brings, and then by name", () => {
  expect(inOrder("closes")).toEqual(["Website", "Customer portal", "Audit", "Care plan"]);
  // No follow-up comes after one without a day.
  expect(inOrder("followUp")).toEqual(["Customer portal", "Website", "Audit", "Care plan"]);
  // 24,000 and twelve times 1,800 are more than 40,000.
  expect(inOrder("value")).toEqual(["Customer portal", "Website", "Audit", "Care plan"]);
});

const ended = (name: string, state: "won" | "lost", closedOn: string) =>
  deal(name, { state, closedOn, closesOn: "2027-01-01" });
it("puts won and lost deals behind the open ones, the newest first", () => {
  const deals = [
    ended("Shop", "won", "2026-11-02"),
    care,
    ended("Kiosk", "lost", "2026-12-20"),
    website,
  ];
  const every = { ...noDealFilter, state: dealState.options };
  expect(
    dealsInOrder(deals, [every], "closes", { me: null, today, followUps }).map(({ name }) => name),
  ).toEqual(["Website", "Care plan", "Kiosk", "Shop"]);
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

it("shows won and lost deals only when a filter names them", () => {
  const won = deal("Won", { state: "won", closedOn: today });
  const lost = deal("Lost", { state: "lost", closedOn: today, lostReason: "price" });
  const named = (...filters: Array<Partial<DealFilter>>) =>
    dealsInOrder(
      [won, lost, care],
      filters.map((filter) => ({ ...noDealFilter, ...filter })),
      "name",
      { me: jay, today, followUps },
    ).map(({ name }) => name);
  expect(named({})).toEqual(["Care plan"]);
  expect(named({ state: ["won"] })).toEqual(["Won"]);
  expect(named({ state: ["open", "won", "lost"] }, {})).toEqual(["Care plan", "Lost", "Won"]);
  expect(named({ state: ["open", "won", "lost"] }, { state: ["lost"] })).toEqual(["Lost"]);
});

it("renews a won deal from 60 days before its end until its renewal is decided", () => {
  const hosting = (endsOn: string | null, values: Partial<DealSummary> = {}) =>
    deal(`Until ${endsOn}`, { state: "won", closedOn: today, monthly: 100, endsOn, ...values });
  const when = (...given: Parameters<typeof hosting>) => renewalOf(hosting(...given), today);
  const [in59, in60, in61] = ["2027-03-05", "2027-03-06", "2027-03-07"];
  expect([in59, in60, in61, "2026-12-01"].map((day) => when(day))).toEqual([
    "due",
    "due",
    "later",
    "due",
  ]);
  expect(when(null)).toBeNull();
  expect(when(in59, { monthly: null, once: 100 })).toBeNull();
  expect(when(in59, { state: "open" })).toBeNull();
  expect(when(in59, { willRenew: false })).toBeNull();
  const next = { id: "next", name: "Next", stage: "Lead" };
  expect(when(in59, { renewal: { ...next, state: "open" } })).toBe("due");
  expect(when(in59, { renewal: { ...next, state: "won" } })).toBeNull();
  expect(
    toRenew([hosting(in60), hosting(in61), hosting(in59)], "due", today).map((it) => it.endsOn),
  ).toEqual([in59, in60]);
});

it("names a renewal after its year", () => {
  expect(renewalName("Hosting", "2028-01-01")).toBe("Hosting 2028");
  expect(renewalName("Hosting 2027", "2028-01-01")).toBe("Hosting 2028");
  expect(renewalName("x".repeat(200), "2028-01-01")).toHaveLength(200);
});
