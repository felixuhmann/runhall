import type { ChangeDealInput, DealActivity, DealSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { Refusal } from "./api.ts";
import {
  dealPath,
  dealStartIn,
  dealsPath,
  describeDealActivity,
  describeDealRefusal,
  readAmount,
  sumInWords,
  writeAmount,
} from "./deals.ts";
import type { DealAddress } from "./deals.ts";

const deal = (once: number | null, monthly: number | null): DealSummary => ({
  id: "portal",
  name: "Customer portal",
  company: { id: "northstar", name: "Northstar" },
  stage: { id: "lead", name: "Lead" },
  owner: null,
  once,
  monthly,
  closesOn: null,
  source: null,
  sentBy: null,
  mainContact: null,
  labels: [],
  lastContact: null,
  fields: {},
});

describe("an amount", () => {
  it.each([
    ["1800", 180_000],
    ["1.800", 180_000],
    ["1,800.50", 180_050],
    ["1.800,5", 180_050],
    ["1 800 000", 180_000_000],
    ["€24,000", 2_400_000],
    ["CHF 1’800.05", undefined],
    ["1’800.05", 180_005],
    ["0", 0],
    [" ", null],
    ["12.34.56", undefined],
    ["1,80,000", undefined],
    ["-5", undefined],
    ["a lot", undefined],
  ])("%j is read as people write it", (text, hundredths) => {
    expect(readAmount(text)).toBe(hundredths);
  });

  it("is written so that it reads back as the same", () => {
    expect([180_000, 180_050, 5, null].map(writeAmount)).toEqual(["1800", "1800.50", "0.05", ""]);
    for (const hundredths of [180_000, 180_050, 5, 123_456_789]) {
      expect(readAmount(writeAmount(hundredths))).toBe(hundredths);
    }
  });
});

it("adds up once and each month apart", () => {
  expect(sumInWords([deal(2_400_000, 180_000), deal(50, null), deal(null, null)], "EUR")).toBe(
    "€24,000.50 once and €1,800 a month in 3 deals",
  );
  expect(sumInWords([deal(null, 100)], "USD")).toBe("$1 a month in 1 deal");
  expect(sumInWords([deal(null, null)], "EUR")).toBe("No value yet in 1 deal");
});

const usual: DealAddress = {
  view: "all",
  owner: [],
  stage: [],
  company: [],
  source: [],
  label: [],
  closes: [],
  followUp: [],
  fields: [],
  order: "closes",
  layout: "board",
};

describe("the address of deals", () => {
  it("leaves out what is usual, and brings the list along to a deal", () => {
    expect(dealsPath("w", usual)).toBe("/w/w/sales/deals");
    expect(dealPath("w", "portal", { ...usual, view: "mine", order: "value" })).toBe(
      "/w/w/sales/deals/portal?view=mine&order=value",
    );
  });

  it("says what a deal starts with that is added there", () => {
    expect(dealStartIn(usual, "ana")).toEqual({
      ownerId: "ana",
      companyId: null,
      stageId: null,
      source: null,
      labelIds: [],
    });
    expect(
      dealStartIn(
        {
          ...usual,
          owner: ["sam"],
          company: ["northstar"],
          stage: ["lead", "proposal"],
          source: ["none"],
          label: ["eu"],
        },
        "ana",
      ),
    ).toEqual({
      ownerId: "sam",
      companyId: "northstar",
      stageId: null,
      source: null,
      labelIds: ["eu"],
    });
    expect(dealStartIn({ ...usual, owner: ["none"] }, "ana").ownerId).toBeNull();
    expect(dealStartIn({ ...usual, owner: ["none"], view: "mine" }, "ana").ownerId).toBe("ana");
  });
});

const by = (name: string) => ({
  by: { name, face: null },
  at: "2027-01-05T09:00:00.000Z",
  thread: null,
});
const ren = { id: "ren", name: "Ren Ito" };
const sam = { userId: "sam", name: "Sam" };

const hours = { id: "hours", name: "Hours", type: "number" } as const;
const starts = { id: "starts", name: "Starts", type: "date" } as const;
const work = { id: "work", name: "Type of work", type: "choice" } as const;

describe("what happened to a deal", () => {
  it.each<[DealActivity, string]>([
    [{ ...by("Ana"), kind: "created" }, "Ana added this deal"],
    [
      { ...by("Ana"), kind: "stage", from: "Lead", to: "Proposal" },
      "Ana moved it from Lead to Proposal",
    ],
    [
      { ...by("Ana"), kind: "company", from: { id: "n", name: "Northstar" }, to: null },
      "Ana changed the customer from Northstar to a deleted company",
    ],
    [
      { ...by("Ana"), kind: "once", from: null, to: 2_400_000 },
      "Ana set the value once to €24,000",
    ],
    [
      { ...by("Ana"), kind: "monthly", from: 180_000, to: 200_000 },
      "Ana changed the value a month from €1,800 to €2,000",
    ],
    [
      { ...by("Ana"), kind: "closesOn", from: "2020-01-29", to: null },
      "Ana removed the closing day 29 Jan 2020",
    ],
    [
      { ...by("Ana"), kind: "source", from: null, to: "existing_customer" },
      "Ana set the source to Existing customer",
    ],
    [{ ...by("Ana"), kind: "sentBy", from: null, to: ren }, "Ana noted that Ren Ito sent it"],
    [
      { ...by("Ana"), kind: "contact", contact: ren, added: false },
      "Ana removed the contact Ren Ito",
    ],
    [
      { ...by("Kim"), kind: "owner_left", who: sam },
      "Sam left the workspace, so this deal has no owner",
    ],
    [{ ...by("Ana"), kind: "field", field: hours, from: null, to: 1200 }, "Ana set Hours to 1,200"],
    [
      { ...by("Ana"), kind: "field", field: starts, from: "2020-01-29", to: "2020-02-01" },
      "Ana changed Starts from 29 Jan 2020 to 1 Feb 2020",
    ],
    [
      { ...by("Ana"), kind: "field", field: work, from: "App", to: null },
      "Ana cleared Type of work, which was App",
    ],
    [{ ...by("Ana"), kind: "trashed" }, "Ana moved it to Trash"],
  ])("%# reads as a sentence", (line, text) => {
    expect(describeDealActivity(line, "EUR")).toBe(text);
  });
});

const NOT_SAVED = "Your change was not saved.";
const refused = (code: string, input: ChangeDealInput) =>
  describeDealRefusal(
    new Refusal(code),
    input,
    {
      activity: [
        { ...by("Ana"), kind: "stage", from: "Lead", to: "Qualified" },
        { ...by("Sam"), kind: "stage", from: "Qualified", to: "Proposal" },
        { ...by("Ana"), kind: "once", from: null, to: 100 },
        { ...by("Sam"), kind: "field", field: hours, from: null, to: 9 },
        { ...by("Ana"), kind: "field", field: work, from: null, to: "App" },
      ],
    },
    "EUR",
  );

describe("a change of a deal that was refused", () => {
  const setHours = { property: "field", fieldId: "hours", from: null, to: 10 } as const;
  const stage = { property: "stage", from: "lead", to: "proposal" } as const;

  it("says what someone else did instead", () => {
    expect(refused("changed_elsewhere", stage)).toBe(
      `Sam moved it from Qualified to Proposal. ${NOT_SAVED}`,
    );
    expect(refused("changed_elsewhere", { property: "monthly", from: null, to: 5 })).toBe(
      `This changed elsewhere. ${NOT_SAVED}`,
    );
    expect(refused("changed_elsewhere", setHours)).toBe(`Sam set Hours to 9. ${NOT_SAVED}`);
  });

  it("says what is gone", () => {
    expect(refused("invalid", stage)).toBe(`This stage is no longer there. ${NOT_SAVED}`);
    expect(refused("invalid", { property: "contact", contactId: "ren", isOn: true })).toBe(
      `This contact is no longer there. ${NOT_SAVED}`,
    );
    expect(refused("invalid", setHours)).toBe(`Someone deleted this field or choice. ${NOT_SAVED}`);
    expect(refused("not_found", stage)).toBe("Someone moved this deal to Trash or deleted it.");
  });
});
