import type { LostReason } from "../src/deals/closing.ts";
import type { DealSummary } from "../src/deals/deal.ts";
import { monthAfter } from "../src/period.ts";
import type { DealSource } from "../src/sales-activity/activity.ts";

/**
 * Forty deals for the tests of Reports. Every number below them was counted by hand and is no
 * result of the code. Amounts are in euros.
 */
interface OfForty {
  name: string;
  owner: "Jay" | "Mira" | null;
  source: DealSource | null;
  once: number | null;
  monthly: number | null;
  addedOn: string;
  closedOn?: string;
  lost?: LostReason;
  renews?: string;
  /** Of an open one, so many months after this one. Null without a closing day. */
  closesIn?: number | null;
}

type Won = [
  closedOn: string,
  addedOn: string,
  name: string,
  owner: OfForty["owner"],
  source: DealSource | null,
  once: number | null,
  monthly: number | null,
  renews?: string,
];
// prettier-ignore
const won: Array<Won> = [
  ["2026-01-01", "2025-12-22", "Website Alba",      "Jay",  "referral",          12_000,  null],
  ["2026-02-10", "2026-01-11", "Shop Birk",         "Jay",  "referral",          18_500,  null],
  ["2026-02-20", "2026-02-20", "Care Birk",         "Jay",  "existing_customer", null,    450],
  ["2026-04-15", "2026-03-01", "App Cedar",         "Mira", "inbound",           40_000,  1200],
  ["2026-04-30", "2026-04-10", "Audit Dune",        "Mira", "referral",          3200.5,  null],
  ["2026-05-04", "2026-04-29", "Hosting Elm 2026",  "Mira", "existing_customer", null,    300],
  ["2026-06-18", "2026-03-20", "Portal Fjord",      "Mira", "referral",          64_000,  1800],
  ["2026-06-30", "2026-06-05", "Brand Gale",        null,   "outreach",          9800,    null],
  ["2026-09-01", "2026-08-20", "Hosting Elm 2027",  "Jay",  "existing_customer", null,    380, "Hosting Elm 2026"],
  ["2026-09-15", "2026-09-01", "Portal Fjord 2027", "Mira", "existing_customer", 1500,    1500, "Portal Fjord"],
  ["2026-10-10", "2026-08-26", "Shop Hazel",        "Jay",  "inbound",           22_000,  250],
  ["2026-11-05", "2026-10-06", "Site Iris",         "Jay",  "event",             7250,    null],
  ["2026-12-01", "2026-12-11", "Store Juno",        "Mira", null,                null,    null],
  ["2026-12-20", "2026-10-21", "App Kite",          "Mira", "referral",          31_000,  900],
  // Before 2026.
  ["2025-12-31", "2025-10-01", "App Lund",          "Jay",  "referral",          99_000,  5000],
];
// prettier-ignore
const lost: Array<[closedOn: string, name: string, OfForty["owner"], DealSource | null, LostReason]> = [
  ["2026-01-20", "Site Moss",     "Jay",  "inbound",  "no_answer"],
  ["2026-02-03", "Shop Nord",     "Mira", "inbound",  "price"],
  ["2026-02-27", "App Oslo",      "Mira", "outreach", "no_answer"],
  ["2026-03-09", "Audit Pine",    "Jay",  "referral", "timing"],
  ["2026-03-30", "Portal Quill",  "Mira", "inbound",  "no_answer"],
  ["2026-04-21", "Store Reed",    "Mira", "inbound",  "competitor"],
  ["2026-05-12", "Brand Sand",    null,   "outreach", "price"],
  ["2026-05-29", "Site Tarn",     "Jay",  "inbound",  "timing"],
  ["2026-06-16", "App Umber",     "Mira", "outreach", "no_answer"],
  ["2026-07-07", "Shop Vale",     "Mira", null,       "other"],
  ["2026-07-28", "Audit Wren",    "Jay",  "referral", "timing"],
  ["2026-08-14", "Portal Yew",    "Mira", "inbound",  "no_answer"],
  ["2026-09-22", "Store Zinc",    "Mira", "event",    "price"],
  ["2026-10-19", "Brand Amber",   null,   "referral", "competitor"],
  ["2026-11-17", "Site Basalt",   "Jay",  "inbound",  "no_answer"],
  ["2026-12-15", "App Coral",     "Mira", "outreach", "timing"],
  // Before 2026.
  ["2025-11-30", "Shop Delta",    "Jay",  "inbound",  "price"],
];
// prettier-ignore
const open: Array<[closesIn: number | null, name: string, OfForty["owner"], once: number | null, monthly: number | null]> = [
  [-2,   "Portal Ember",  "Jay",  20_000, null],
  [-1,   "App Flint",     "Mira", 5500,   200],
  [0,    "Site Grove",    "Jay",  56_500, null],
  [0,    "Care Heath",    "Mira", null,   1800],
  [1,    "Shop Inlet",    "Jay",  51_000, 650],
  [1,    "Brand Jade",    null,   9000,   null],
  [null, "Audit Knoll",   "Jay",  12_000, null],
  [null, "Store Larch",   "Mira", null,   null],
];

export const FORTY: Array<OfForty> = [
  ...won.map(([closedOn, addedOn, name, owner, source, once, monthly, renews]) => ({
    closedOn,
    addedOn,
    name,
    owner,
    source,
    once,
    monthly,
    ...(renews && { renews }),
  })),
  ...lost.map(([closedOn, name, owner, source, reason]) => ({
    closedOn,
    name,
    owner,
    source,
    lost: reason,
    once: 10_000,
    monthly: 100,
    addedOn: "2025-10-01",
  })),
  ...open.map(([closesIn, name, owner, once, monthly]) => ({
    closesIn,
    name,
    owner,
    source: "inbound" as const,
    once,
    monthly,
    addedOn: "2025-10-01",
  })),
];
export const dealCalled = (name: string, values: Partial<DealSummary> = {}): DealSummary => ({
  id: name,
  name,
  company: { id: "northstar", name: "Northstar" },
  stage: { id: "lead", name: "Lead" },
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
const owners = { Jay: { userId: "jay", name: "Jay" }, Mira: { userId: "mira", name: "Mira" } };
const cents = (amount: number | null) => (amount === null ? null : Math.round(amount * 100));
export const fortyDeals = (today: string) =>
  FORTY.map((it) =>
    dealCalled(it.name, {
      owner: it.owner && owners[it.owner],
      source: it.source,
      once: cents(it.once),
      monthly: cents(it.monthly),
      addedOn: it.addedOn,
      state: it.closedOn === undefined ? "open" : it.lost ? "lost" : "won",
      closedOn: it.closedOn ?? null,
      lostReason: it.lost ?? null,
      renews: it.renews === undefined ? null : { id: it.renews, name: it.renews },
      closesOn: typeof it.closesIn === "number" ? `${monthAfter(today, it.closesIn)}-28` : null,
    }),
  );

export const YEAR_2026 = "2026-01-01..2026-12-31";
/** Expected months are the one before today’s and older, that of today, the next, and none. */
export const COUNTED = {
  everyone: {
    won: { deals: 14, once: 209_250.5 },
    // 450 + 1200 + 300 + 1800 + 80 + 0 + 250 + 900
    wonMonthly: { deals: 7, monthly: 4980 },
    lost: 16,
    share: 47,
    // 0 5 10 12 14 20 [25] 30 30 45 45 60 90
    daysToWin: 25,
    months: [
      [1, 12_000],
      [2, 18_500],
      [0, 0],
      [2, 43_200.5],
      [1, 0],
      [2, 73_800],
      [0, 0],
      [0, 0],
      [2, 1500],
      [1, 22_000],
      [1, 7250],
      [2, 31_000],
    ],
    open: { deals: 8, once: 154_000, monthly: 2650 },
    expected: [
      [2, 25_500, 200],
      [2, 56_500, 1800],
      [2, 60_000, 650],
      [2, 12_000, 0],
    ],
    sources: [
      ["referral", 5, 8],
      ["existing_customer", 4, 4],
      ["inbound", 2, 9],
      ["outreach", 1, 5],
      ["event", 1, 2],
      [null, 1, 2],
    ],
    reasons: [
      ["no_answer", 6],
      ["timing", 4],
      ["price", 3],
      ["competitor", 2],
      ["other", 1],
    ],
  },
  jay: {
    won: { deals: 6, once: 59_750 },
    // 450 + 80, because Mira won Hosting Elm 2026, + 250
    wonMonthly: { deals: 3, monthly: 780 },
    lost: 5,
    share: 55,
    // 0 10 [12 30] 30 45
    daysToWin: 21,
    open: { deals: 4, once: 139_500, monthly: 650 },
    reasons: [
      ["timing", 3],
      ["no_answer", 2],
    ],
  },
};
