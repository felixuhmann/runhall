import type { SalesKind } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { planImport } from "./sales-import.rules.ts";
import type { ImportChoice } from "./sales-import.rules.ts";
import type { ImportWorld, KnownRow, Subject } from "./subjects.rules.ts";

const known = (id: string, name: string, more: Partial<KnownRow> = {}): KnownRow => ({
  id,
  name,
  isTrashed: false,
  has: [],
  companyId: null,
  emails: [],
  domains: [],
  labelIds: [],
  contactIds: [],
  fieldIds: [],
  ...more,
});
const LEAD = { id: "stage-lead", name: "Lead" };
const world = (more: Partial<ImportWorld> = {}): ImportWorld => ({
  currency: "EUR",
  members: [{ id: "sam", name: "Sam Field", email: "sam@example.test" }],
  labels: [
    { id: "vip", name: "VIP" },
    { id: "print", name: "Design, print" },
  ],
  stages: [LEAD],
  fields: [],
  companies: [],
  contacts: [],
  deals: [],
  ...more,
});
function plan(
  kind: SalesKind,
  [header = [], ...rows]: Array<Array<string>>,
  there: Partial<ImportWorld> = {},
  choice: Partial<ImportChoice> = {},
) {
  let ids = 0;
  const made = planImport(
    { header, rows: rows.map((cells, index) => ({ number: index + 2, cells })), delimiter: "," },
    { kind, columns: null, stages: {}, ...choice },
    world(there),
    () => `new-${(ids += 1)}`,
  );
  if (!made) {
    throw new Error("The columns do not fit.");
  }
  return made;
}
/** What is written, without what stays as it is. */
const said = ({ kind, id, isNew, name, companyId, stageId, adds }: Subject) => ({
  kind,
  id,
  isNew,
  name,
  ...(kind === "deal" && { companyId, stageId }),
  ...adds.values,
  ...(adds.emails.size > 0 && { emails: [...adds.emails] }),
  ...(adds.labelIds.size > 0 && { labelIds: [...adds.labelIds] }),
  ...(adds.contactIds.size > 0 && { contactIds: [...adds.contactIds] }),
});

const KESTREL = known("kestrel", "Kestrel Health", {
  domains: ["kestrel.example"],
  has: ["domain"],
});

it("makes one company of three names with one domain, wherever the rows stand", () => {
  const { preview, subjects } = plan("contact", [
    ["Name", "Email", "Company"],
    ["Ida", "", "Kestrel"],
    ["Nadia", "nadia@kestrel.example", "Kestrel Health"],
    ["Omar", "omar@kestrel.example", "Kestrel"],
    ["Pia", "pia@kestrel.example", "kestrel.example"],
    ["Lone", "lone@else.example", ""],
  ]);
  expect(preview).toMatchObject({ newCount: 5, companyCount: 1, usedCompanyCount: 1 });
  expect(preview.together).toEqual([
    { names: ["Kestrel Health", "Kestrel", "kestrel.example"], domain: "kestrel.example" },
  ]);
  const [company, ...contacts] = subjects.map(said);
  expect(company).toEqual({
    kind: "company",
    id: company?.id,
    isNew: true,
    name: "Kestrel Health",
    domain: "kestrel.example",
  });
  expect(contacts.map(({ companyId }) => companyId)).toEqual([
    company?.id,
    company?.id,
    company?.id,
    company?.id,
    undefined,
  ]);
});

it("knows a contact by any address and overwrites nothing", () => {
  const { preview, subjects } = plan(
    "contact",
    [
      ["Name", "Email", "Role", "Phone", "Company"],
      ["Nadia F.", "nadia@else.example; NADIA@kestrel.example", "Owner", "+43 1", "Other"],
      ["Nadia F.", "nadia@kestrel.example", "Boss", "+43 2", ""],
    ],
    {
      companies: [KESTREL],
      contacts: [
        known("nadia", "Nadia Farah", {
          emails: ["nadia@kestrel.example"],
          has: ["role", "companyId"],
          companyId: "kestrel",
        }),
      ],
    },
  );
  expect(preview).toMatchObject({ newCount: 0, knownCount: 1, repeatedCount: 1, filledCount: 1 });
  // No company is made for someone who has one.
  expect(subjects.map(said)).toEqual([
    {
      kind: "contact",
      id: "nadia",
      isNew: false,
      name: "Nadia Farah",
      phone: "+43 1",
      emails: ["nadia@else.example"],
    },
  ]);
});

it("knows one without an address by the name and the company", () => {
  const { preview } = plan(
    "contact",
    [
      ["Name", "Company"],
      ["Nadia Farah", "Kestrel Health"],
      ["Nadia Farah", "Harbor"],
      ["Nadia Farah", "harbor"],
    ],
    {
      companies: [KESTREL],
      contacts: [known("nadia", "Nadia Farah", { has: ["companyId"], companyId: "kestrel" })],
    },
  );
  expect(preview).toMatchObject({ newCount: 1, knownCount: 1, repeatedCount: 1, companyCount: 1 });
});

it("says why rows are left out", () => {
  const trashed = { isTrashed: true };
  const { preview } = plan(
    "contact",
    [
      ["Name", "Email", "Company", "Phone"],
      ["", "", "", ""],
      ["", "", "Harbor", "+43"],
      ["Gone", "gone@else.example", "", ""],
      ["Ben", "ben@old.example", "", ""],
      ["x".repeat(201), "", "", ""],
      ["", "only@mail.example", "", ""],
    ],
    {
      companies: [known("old", "Old", { domains: ["old.example"], ...trashed })],
      contacts: [known("gone", "Gone", { emails: ["gone@else.example"], ...trashed })],
    },
  );
  expect(preview.leftOut).toEqual([
    { reason: "empty", count: 1, rows: [2] },
    { reason: "no_name", count: 1, rows: [3] },
    { reason: "in_trash", count: 1, rows: [4] },
    { reason: "company_in_trash", count: 1, rows: [5] },
    { reason: "long_name", count: 1, rows: [6] },
  ]);
  expect(preview).toMatchObject({ newCount: 1, leftOutCount: 5, companyCount: 0 });
});

it("gives nothing of a contact who is left out to another of that name", () => {
  const { preview, subjects } = plan(
    "contact",
    [
      ["Name", "Email"],
      ["Ben", "ben@old.example"],
      ["Ben", ""],
    ],
    { companies: [known("old", "Old", { domains: ["old.example"], isTrashed: true })] },
  );
  expect(preview.leftOut).toEqual([{ reason: "company_in_trash", count: 1, rows: [2] }]);
  expect(subjects.map(said)).toEqual([
    { kind: "contact", id: expect.any(String), isNew: true, name: "Ben" },
  ]);
});

it("gives nothing of a deal that is left out to its company", () => {
  const { preview, subjects } = plan(
    "deal",
    [
      ["Name", "Company", "Company website", "Stage"],
      ["Portal", "Kestrel", "https://trash.example", "Lead"],
      ["Shop", "Kestrel", "https://none.example", ""],
      ["App", "Kestrel", "https://kestrel.example", "Lead"],
    ],
    {
      companies: [known("kestrel", "Kestrel")],
      deals: [known("portal", "Portal", { companyId: "kestrel", isTrashed: true })],
    },
  );
  expect(preview.leftOut).toEqual([
    { reason: "in_trash", count: 1, rows: [2] },
    { reason: "no_stage", count: 1, rows: [3] },
  ]);
  expect(subjects.map(said)).toMatchObject([
    { id: "kestrel", domain: "kestrel.example", website: "https://kestrel.example/" },
    { name: "App", companyId: "kestrel" },
  ]);
});

it("knows a company by its domain, and else by its name", () => {
  const { preview, subjects } = plan(
    "company",
    [
      ["Name", "Website", "Owner", "Relationship", "Labels", "About"],
      ["Kestrel", "www.kestrel.example", "Sam Field", "Customer", "VIP, Nobody", "Clinics"],
      ["Harbor", "harbor.example", "", "", "Design, print; VIP", ""],
      ["Kestrel Health", "kestrel.org.example", "", "Former customer", "", ""],
      ["harbor", "", "sam@example.test", "", "", ""],
      ["", "https://lone.example", "Somebody", "", "", ""],
    ],
    { companies: [KESTREL, known("harbor", "Harbor", { has: ["about"] })] },
  );
  expect(preview).toMatchObject({ newCount: 2, knownCount: 2, repeatedCount: 1, filledCount: 2 });
  expect(preview.ignored).toEqual([
    { column: "Owner", count: 1, example: "Somebody" },
    { column: "Labels", count: 1, example: "Nobody" },
  ]);
  expect(subjects.map(said)).toEqual([
    {
      kind: "company",
      id: "kestrel",
      isNew: false,
      name: "Kestrel Health",
      website: "https://www.kestrel.example/",
      ownerId: "sam",
      about: "Clinics",
      labelIds: ["vip"],
    },
    {
      kind: "company",
      id: "harbor",
      isNew: false,
      name: "Harbor",
      website: "https://harbor.example/",
      domain: "harbor.example",
      ownerId: "sam",
      labelIds: ["print", "vip"],
    },
    expect.objectContaining({ name: "Kestrel Health", isNew: true, domain: "kestrel.org.example" }),
    expect.objectContaining({ name: "Lone", isNew: true, domain: "lone.example" }),
  ]);
  expect(subjects.map(({ relationship }) => relationship)).toEqual([
    "customer",
    null,
    "former_customer",
    null,
  ]);
});

const DEALS = [
  ["Deal Name", "Associated Company", "Deal Stage", "Amount", "Close Date", "Associated Contact"],
  [
    "Portal",
    "Kestrel Health",
    "lead",
    "1.800,00 €",
    "29.01.2027",
    "Nadia Farah (nadia@kestrel.example)",
  ],
  ["Portal", "Kestrel Health", "Lead", "", "", ""],
  ["Portal", "Harbor", "Closed won", "0", "", "Nobody"],
  ["Portal", "", "Lead", "", "", ""],
];
const NADIA = known("nadia", "Nadia Farah", {
  emails: ["nadia@kestrel.example"],
  companyId: "kestrel",
});

it("puts deals into companies and stages, and finds the same ones again", () => {
  const there = { companies: [KESTREL], contacts: [NADIA] };
  const { preview, subjects } = plan("deal", DEALS, there);
  expect(preview).toMatchObject({ newCount: 2, leftOutCount: 2, companyCount: 0 });
  expect(preview.leftOut.map(({ reason }) => reason)).toEqual(["no_stage", "no_company"]);
  expect(preview.stages).toEqual([{ name: "Closed won", count: 1, to: null }]);
  expect(preview.columns[3]).toMatchObject({ example: "1.800,00 €", readAs: "€1,800" });
  const [first, second] = subjects.map(said);
  expect(first).toEqual({
    kind: "deal",
    id: first?.id,
    isNew: true,
    name: "Portal",
    companyId: "kestrel",
    stageId: LEAD.id,
    once: 180_000,
    closesOn: "2027-01-29",
    contactIds: ["nadia"],
    mainContactId: "nadia",
  });
  expect(second).toMatchObject({ name: "Portal", companyId: "kestrel" });

  const chosen = plan("deal", DEALS, there, { stages: { "closed won": LEAD.id } });
  expect(chosen.preview).toMatchObject({ newCount: 3, companyCount: 1 });
  expect(chosen.preview.stages).toEqual([{ name: "Closed won", count: 1, to: LEAD.id }]);

  // One of the two is there. A known deal needs no stage and stays in the one it has.
  const again = plan("deal", DEALS, {
    ...there,
    deals: [
      known("portal", "portal", { companyId: "kestrel", has: ["once"], contactIds: ["nadia"] }),
    ],
  });
  expect(again.preview).toMatchObject({ newCount: 1, knownCount: 1 });
  expect(again.subjects.map(said)[0]).toMatchObject({ id: "portal", closesOn: "2027-01-29" });
  expect(again.subjects.map(said)[0]).not.toHaveProperty("once");
});

it("leaves out a row whose stage is none of ours, also when the deal is known", () => {
  const rows = [
    ["Deal Name", "Associated Company", "Deal Stage", "Amount"],
    ["Portal", "Kestrel Health", "Closed won", "500"],
    ["Portal", "Kestrel Health", "", "900"],
  ];
  const there = {
    companies: [KESTREL],
    deals: [known("portal", "Portal", { companyId: "kestrel" })],
  };
  const { preview, subjects } = plan("deal", rows, there);
  expect(preview).toMatchObject({ knownCount: 1, filledCount: 1, newCount: 0 });
  expect(preview.leftOut).toEqual([{ reason: "no_stage", count: 1, rows: [2] }]);
  expect(subjects.map(said)).toMatchObject([{ id: "portal", once: 90_000 }]);
  const mapped = plan("deal", rows, there, { stages: { "closed won": LEAD.id } });
  expect(mapped.subjects.map(said)[0]).toMatchObject({ id: "portal", once: 50_000 });
});

it("makes a new field with the choices of the column", () => {
  const rows = [
    ["Name", "Status"],
    ["Ida", "warm"],
    ["Omar", "Cold"],
    ["Pia", "WARM"],
  ];
  expect(plan("contact", rows).preview.columns[1]).toMatchObject({
    to: null,
    newFields: ["text", "choice"],
  });
  const { fields, subjects } = plan("contact", rows, {}, { columns: ["name", "new:choice"] });
  const [field] = fields;
  expect(field).toMatchObject({ kind: "contact", name: "Status", type: "choice" });
  expect(field?.choices.map(({ name }) => name)).toEqual(["warm", "Cold"]);
  const [warm] = field?.choices ?? [];
  expect(subjects.map(({ adds }) => adds.fields.get(field?.id ?? ""))).toEqual([
    warm?.id,
    field?.choices[1]?.id,
    warm?.id,
  ]);
});

it("refuses a column that cannot go where it should", () => {
  const rows = [
    ["Name", "Status"],
    ["Ida", "warm"],
  ];
  for (const columns of [["name"], ["name", "stage"], ["name", "new:date"], ["name", "field:x"]]) {
    expect(() => plan("contact", rows, {}, { columns })).toThrow("do not fit");
  }
});

it("takes no name that every object has for a property, but a field of the team may have it", () => {
  const rows = [
    ["Name", "toString"],
    ["Ida", "warm"],
  ];
  expect(() => plan("contact", rows, {}, { columns: ["name", "toString"] })).toThrow("do not fit");
  const own = { id: "own", kind: "contact", name: "toString", type: "text" } as const;
  const fields = [{ ...own, choices: [] }];
  for (const columns of [null, ["name", "field:own"]]) {
    const { preview, subjects } = plan("contact", rows, { fields }, { columns });
    expect(preview.columns[1]).toMatchObject({ to: "field:own" });
    expect(subjects[0]?.adds.fields.get("own")).toBe("warm");
  }
});

it("keeps one example of what it cannot use, and counts the rest", () => {
  const rows = Array.from({ length: 3 }, (_, n) => [`Person ${n}`, `Old ${n}; VIP; Gone ${n}`]);
  const { preview } = plan("company", [["Name", "Label"], ...rows]);
  expect(preview.ignored).toEqual([{ column: "Label", count: 6, example: "Old 0" }]);
});
