import { readCsv, salesReport, writeCsv } from "@company/shared";
import type { ContactSummary, DealSummary, SalesField } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { YEAR_2026, fortyDeals } from "../../../../../../packages/shared/test/forty-deals.ts";
import { contactsTable, dealsTable, reportTable } from "./sales-export.ts";

const field = (id: string, name: string, type: SalesField["type"]): SalesField => ({
  id,
  kind: "contact",
  name,
  type,
  choices: type === "choice" ? [{ id: "vip", name: "VIP" }] : [],
});
const nadia: ContactSummary = {
  id: "nadia",
  name: "Nadia Farah",
  role: "=HYPERLINK(1)",
  company: { id: "kestrel", name: "Kestrel; Health" },
  emails: ["nadia@kestrel.example", "nadia@mail.example"],
  phone: "+43 1 234",
  link: null,
  owner: null,
  doNotContact: true,
  lastContact: null,
  fields: { tier: "vip", since: "2026-05-04", seats: 1200.5 },
};

it.each([true, false])("says of a contact what an import reads again", async (decimalComma) => {
  const table = contactsTable(
    [nadia],
    [
      field("tier", "Tier", "choice"),
      field("since", "Since", "date"),
      field("seats", "Seats", "number"),
      field("city", "City", "text"),
    ],
  );
  const read = readCsv(new Uint8Array(await writeCsv(table, decimalComma).arrayBuffer()));
  expect(read).toMatchObject({
    header: [
      "Name",
      "Email",
      "Role",
      "Company",
      "Phone",
      "Link",
      "Owner",
      "Do not contact",
      "Last contact",
      "Tier",
      "Since",
      "Seats",
      "City",
    ],
    rows: [
      {
        cells: [
          "Nadia Farah",
          "nadia@kestrel.example; nadia@mail.example",
          "=HYPERLINK(1)",
          "Kestrel; Health",
          "+43 1 234",
          "",
          "",
          "Yes",
          "",
          "VIP",
          "2026-05-04",
          decimalComma ? "1200,5" : "1200.5",
          "",
        ],
      },
    ],
  });
});

it("writes the value of a deal as a number, its stage and labels by name, and how it ended", () => {
  const deal: DealSummary = {
    id: "website",
    name: "Website",
    company: { id: "kestrel", name: "Kestrel" },
    stage: { id: "talking", name: "Talking" },
    owner: { userId: "ana", name: "Ana Rivera" },
    once: 12_850_050,
    monthly: null,
    closesOn: "2027-01-29",
    source: "referral",
    sentBy: null,
    mainContact: { id: "nadia", name: "Nadia Farah" },
    labels: [
      { id: "1", name: "Design" },
      { id: "2", name: "Rush" },
    ],
    lastContact: null,
    fields: {},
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
  };
  const [header, row, lost] = dealsTable(
    [deal, { ...deal, state: "lost", closedOn: "2027-02-01", lostReason: "price" }],
    [],
  );
  expect(Object.fromEntries((header ?? []).map((name, index) => [name, row?.[index]]))).toEqual({
    Name: "Website",
    Company: "Kestrel",
    Stage: "Talking",
    "Value once": 128_500.5,
    "Value a month": null,
    "Closing day": "2027-01-29",
    "Won or lost on": null,
    Reason: null,
    Starts: null,
    Ends: null,
    Project: null,
    Contacts: "Nadia Farah",
    "Sent by": null,
    Source: "Referral",
    Owner: "Ana Rivera",
    Labels: "Design; Rush",
    "Last contact": null,
  });
  expect(lost).toEqual(expect.arrayContaining(["Lost", "2027-02-01", "Too expensive"]));
});

/** Counted by hand, as `COUNTED` in the forty deals. */
it("writes the numbers of the forty deals as Reports shows them", () => {
  const today = "2027-01-05";
  const report = (owner: Array<string>) =>
    reportTable(
      salesReport(fortyDeals(today), { period: YEAR_2026, owner }, { me: "jay", today }),
      "EUR",
    );
  const expected = "Open deals, by expected month";
  const source = "Where won deals came from";
  expect(report([])).toEqual([
    [
      "Part",
      "Name",
      "Deals",
      "Closed deals",
      "Once in EUR",
      "Monthly in EUR",
      "Percent won",
      "Days to win",
    ],
    ["Won and lost", "Won once", 14, null, 209_250.5, null, null, null],
    ["Won and lost", "Won monthly", 7, null, null, 4980, null, null],
    ["Won and lost", "Deals won", 14, 30, null, null, 47, null],
    ["Won and lost", "Days to win", null, null, null, null, null, 25],
    ["Won once, by month", "January 2026", 1, null, 12_000, null, null, null],
    ["Won once, by month", "February 2026", 2, null, 18_500, null, null, null],
    ["Won once, by month", "March 2026", 0, null, 0, null, null, null],
    ["Won once, by month", "April 2026", 2, null, 43_200.5, null, null, null],
    ["Won once, by month", "May 2026", 1, null, 0, null, null, null],
    ["Won once, by month", "June 2026", 2, null, 73_800, null, null, null],
    ["Won once, by month", "July 2026", 0, null, 0, null, null, null],
    ["Won once, by month", "August 2026", 0, null, 0, null, null, null],
    ["Won once, by month", "September 2026", 2, null, 1500, null, null, null],
    ["Won once, by month", "October 2026", 1, null, 22_000, null, null, null],
    ["Won once, by month", "November 2026", 1, null, 7250, null, null, null],
    ["Won once, by month", "December 2026", 2, null, 31_000, null, null, null],
    [expected, "All", 8, null, 154_000, 2650, null, null],
    [expected, "Before this month", 2, null, 25_500, 200, null, null],
    [expected, "January 2027", 2, null, 56_500, 1800, null, null],
    [expected, "February 2027", 2, null, 60_000, 650, null, null],
    [expected, "No closing day", 2, null, 12_000, 0, null, null],
    [source, "Referral", 5, 8, null, null, null, null],
    [source, "Existing customer", 4, 4, null, null, null, null],
    [source, "Inbound", 2, 9, null, null, null, null],
    [source, "Outreach", 1, 5, null, null, null, null],
    [source, "Event", 1, 2, null, null, null, null],
    [source, "No source", 1, 2, null, null, null, null],
    ["Why we lost", "All", 16, null, null, null, null, null],
    ["Why we lost", "No answer", 6, null, null, null, null, null],
    ["Why we lost", "Bad timing", 4, null, null, null, null, null],
    ["Why we lost", "Too expensive", 3, null, null, null, null, null],
    ["Why we lost", "Chose someone else", 2, null, null, null, null, null],
    ["Why we lost", "Other", 1, null, null, null, null, null],
  ]);
  expect(report(["jay"]).slice(1, 5)).toEqual([
    ["Won and lost", "Won once", 6, null, 59_750, null, null, null],
    ["Won and lost", "Won monthly", 3, null, null, 780, null, null],
    ["Won and lost", "Deals won", 6, 11, null, null, 55, null],
    ["Won and lost", "Days to win", null, null, null, null, null, 21],
  ]);
});
