import { readCsv, writeCsv } from "@company/shared";
import type { ContactSummary, DealSummary, SalesField } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { contactsTable, dealsTable } from "./sales-export.ts";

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
