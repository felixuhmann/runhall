import type { ChangeDealInput, DealActivity } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { Refusal } from "@/lib/api/refusal";
import { describeDealActivity, describeDealRefusal, describeEnd } from "./wording.ts";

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

it.each([
  ["2027-01-31", "26 days"],
  ["2027-01-06", "1 day"],
  ["2027-01-05", "today"],
  ["2027-01-04", "1 day ago"],
])("a deal that ends on %s says how long that is away", (endsOn, words) => {
  expect(describeEnd(endsOn, "2027-01-05")).toBe(words);
});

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
    [
      {
        ...by("Ana"),
        kind: "won",
        on: "2020-12-28",
        once: 2_400_000,
        monthly: 180_000,
        startsOn: null,
        endsOn: null,
        project: { id: "portal", name: "Northstar portal" },
      },
      "Ana won it on 28 Dec 2020 for €24,000 + €1,800 a month with the project Northstar portal",
    ],
    [
      {
        ...by("Ana"),
        kind: "lost",
        on: "2020-12-28",
        once: null,
        monthly: null,
        reason: "price",
        note: "Halden was cheaper",
      },
      "Ana lost it on 28 Dec 2020: Too expensive, “Halden was cheaper”",
    ],
    [{ ...by("Ana"), kind: "reopened" }, "Ana opened it again"],
    [
      { ...by("Ana"), kind: "endsOn", from: null, to: "2028-01-31" },
      "Ana set the end to 31 Jan 2028",
    ],
    [
      { ...by("Ana"), kind: "renewal", deal: { id: "next", name: "Hosting 2028" } },
      "Ana started the renewal Hosting 2028",
    ],
    [{ ...by("Ana"), kind: "willRenew", to: false }, "Ana noted that it will not be renewed"],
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
