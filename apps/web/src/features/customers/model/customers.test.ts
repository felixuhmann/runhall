import type {
  ChangeCompanyInput,
  ChangeContactInput,
  CompanyActivity,
  ContactActivity,
  DealSummary,
} from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { Refusal } from "@/lib/api/refusal";
import { customersIn } from "./address.ts";
import { companyOfEmail, shortAddress, typedAddress } from "./company.ts";
import { countCustomers } from "./names.ts";
import {
  describeLastContact,
  describeCompanyActivity,
  describeCompanyRefusal,
  describeContactActivity,
  describeContactRefusal,
  describeOwned,
} from "./wording.ts";

const by = (name: string) => ({
  by: { name, face: null },
  at: "2027-01-05T09:00:00.000Z",
  thread: null,
});
const ana = { userId: "ana", name: "Ana" };
const sam = { userId: "sam", name: "Sam" };
const company = (name: string, owner: typeof ana | null) => ({
  id: name,
  name,
  website: null,
  domain: `${name.toLowerCase()}.example`,
  about: null,
  relationship: "prospect" as const,
  owner,
  labels: [],
  mainContact: null,
  contactCount: 0,
  dealCount: 0,
  lastContact: null,
  fields: {},
});
const contact = (name: string, owner: typeof ana | null) => ({
  id: name,
  name,
  role: null,
  company: null,
  emails: [],
  phone: null,
  link: null,
  owner,
  doNotContact: false,
  lastContact: null,
  fields: {},
});
const portal: DealSummary = {
  id: "portal",
  name: "Customer portal",
  company: { id: "Northstar", name: "Northstar" },
  stage: { id: "lead", name: "Lead" },
  owner: sam,
  once: null,
  monthly: null,
  closesOn: null,
  source: null,
  sentBy: null,
  mainContact: null,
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
  labels: [],
  lastContact: null,
  fields: {},
};
const companies = [company("Northstar", ana), company("Harbor", sam), company("Pier", null)];

describe("who looks after a customer", () => {
  it("has only those of one person under mine", () => {
    expect(customersIn("mine", companies, "ana").map(({ id }) => id)).toEqual(["Northstar"]);
    expect(customersIn("all", companies, "ana")).toHaveLength(3);
  });

  it("counts what someone who leaves owns", () => {
    const [ren, lea] = [contact("Ren", sam), contact("Lea", ana)];
    expect(
      describeOwned("Sam is", { companies, contacts: [ren, lea], deals: [portal] }, "sam"),
    ).toBe(" Sam is the owner of 1 company, 1 contact, and 1 deal. They will have no owner.");
    expect(describeOwned("Ana is", { companies, contacts: [], deals: [] }, "ana")).toBe(
      " Ana is the owner of 1 company. It will have no owner.",
    );
    expect(describeOwned("Kim is", { companies, contacts: [ren], deals: [portal] }, "kim")).toBe(
      "",
    );
    expect(
      describeOwned(
        "Sam is",
        { companies: [], contacts: [], deals: [{ ...portal, state: "won" }] },
        "sam",
      ),
    ).toBe("");
    expect(countCustomers({ contact: 2 })).toBe("2 contacts");
  });
});

describe("an address", () => {
  it("finds the company, or the name of a new one", () => {
    expect(companyOfEmail(" Ren@Northstar.example ", companies)).toEqual({ known: companies[0] });
    expect(companyOfEmail("ada@blue-heron.example", companies)).toEqual({ name: "Blue Heron" });
  });

  it("speaks of no company at a mail provider or while it is typed", () => {
    expect(companyOfEmail("ada@gmail.com", companies)).toBeNull();
    expect(companyOfEmail("ada@north", companies)).toBeNull();
  });

  it("may be typed without its beginning, and is shown without it", () => {
    expect(typedAddress("northstar.example/maps")).toBe("https://northstar.example/maps");
    expect(typedAddress("  ")).toBeNull();
    expect(shortAddress("https://www.northstar.example/")).toBe("northstar.example");
  });
});

const ren = { id: "ren", name: "Ren Ito" };
const northstar = { id: "northstar", name: "Northstar" };

describe("what happened to a customer", () => {
  it.each<[CompanyActivity, string]>([
    [{ ...by("Ana"), kind: "created" }, "Ana added this company"],
    [{ ...by("Ana"), kind: "name", from: "N", to: "S" }, "Ana renamed it from “N” to “S”"],
    [
      { ...by("Ana"), kind: "website", from: null, to: "https://n.example" },
      "Ana set the website to https://n.example",
    ],
    [{ ...by("Ana"), kind: "about", from: null, to: "Maps" }, "Ana wrote what it does"],
    [
      { ...by("Ana"), kind: "relationship", from: "prospect", to: "former_customer" },
      "Ana moved it from Prospect to Former customer",
    ],
    [{ ...by("Ana"), kind: "owner", from: null, to: sam }, "Ana made Sam the owner"],
    [{ ...by("Ana"), kind: "owner", from: sam, to: null }, "Ana removed the owner Sam"],
    [
      { ...by("Kim"), kind: "owner_left", who: sam },
      "Sam left the workspace, so this company has no owner",
    ],
    [
      { ...by("Ana"), kind: "mainContact", from: null, to: ren },
      "Ana made Ren Ito the main contact",
    ],
    [
      { ...by("Ana"), kind: "mainContact", from: { ...ren, name: null }, to: null },
      "Ana removed a deleted contact as the main contact",
    ],
    [
      { ...by("Ana"), kind: "label", label: { id: "eu", name: "EU" }, added: true },
      "Ana added the label EU",
    ],
    [{ ...by("Ana"), kind: "trashed" }, "Ana moved it to Trash"],
  ])("%# reads as a sentence about a company", (line, text) => {
    expect(describeCompanyActivity(line)).toBe(text);
  });

  it.each<[ContactActivity, string]>([
    [
      { ...by("Ana"), kind: "role", from: "CTO", to: "CEO" },
      "Ana changed the role from CTO to CEO",
    ],
    [
      { ...by("Ana"), kind: "phone", from: "+49 40 1", to: null },
      "Ana removed the phone number +49 40 1",
    ],
    [
      { ...by("Ana"), kind: "email", from: null, to: "ren@n.example" },
      "Ana added the address ren@n.example",
    ],
    [{ ...by("Ana"), kind: "company", from: null, to: northstar }, "Ana moved them to Northstar"],
    [
      { ...by("Ana"), kind: "company", from: northstar, to: null },
      "Ana took them out of Northstar",
    ],
    [
      { ...by("Ana"), kind: "doNotContact", from: false, to: true },
      "Ana marked them as Do not contact",
    ],
    [{ ...by("Ana"), kind: "restored" }, "Ana restored them from Trash"],
  ])("%# reads as a sentence about a contact", (line, text) => {
    expect(describeContactActivity(line)).toBe(text);
  });
});

const NOT_SAVED = "Your change was not saved.";
const ofCompany = (code: string, input: ChangeCompanyInput) =>
  describeCompanyRefusal(new Refusal(code), input, {
    activity: [
      { ...by("Ana"), kind: "relationship", from: "prospect", to: "partner" },
      { ...by("Sam"), kind: "relationship", from: "partner", to: "customer" },
      { ...by("Kim"), kind: "owner_left", who: sam },
    ],
    links: [{ id: "one", kind: "web", url: "https://example.com/doc", title: "User guide" }],
  });
const ofContact = (code: string, input: ChangeContactInput) =>
  describeContactRefusal(new Refusal(code), input, {
    activity: [{ ...by("Ana"), kind: "role", from: null, to: "CTO" }],
  });

describe("a change of a customer that was refused", () => {
  const owner = { property: "owner", from: "sam", to: "ana" } as const;

  it("says what someone else did instead", () => {
    expect(
      ofCompany("changed_elsewhere", { property: "relationship", from: "partner", to: "other" }),
    ).toBe(`Sam moved it from Partner to Customer. ${NOT_SAVED}`);
    expect(ofCompany("changed_elsewhere", owner)).toBe(
      `Sam left the workspace, so this company has no owner. ${NOT_SAVED}`,
    );
    expect(ofContact("changed_elsewhere", { property: "role", from: null, to: "CEO" })).toBe(
      `Ana set the role to CTO. ${NOT_SAVED}`,
    );
    expect(ofContact("changed_elsewhere", owner)).toBe(`This changed elsewhere. ${NOT_SAVED}`);
  });

  it("names the link that is there already", () => {
    const to = { kind: "web", url: "https://example.com/doc", title: "Manual" } as const;
    expect(ofCompany("changed_elsewhere", { property: "link", to })).toBe(
      "This address is already linked as “User guide”.",
    );
  });

  it("says what is gone", () => {
    expect(ofCompany("not_found", owner)).toBe(
      "Someone moved this company to Trash or deleted it.",
    );
    expect(ofContact("invalid", owner)).toBe(
      `This person is no longer in the workspace. ${NOT_SAVED}`,
    );
    expect(ofCompany("invalid", { property: "mainContact", from: null, to: "ren" })).toBe(
      `This contact is no longer at the company. ${NOT_SAVED}`,
    );
    expect(ofContact("invalid", { property: "company", from: null, to: "northstar" })).toBe(
      `This company is no longer there. ${NOT_SAVED}`,
    );
  });
});

const last = (day: string) => describeLastContact({ kind: "email", day }, "2027-01-01");
it("says the last contact in words, by the day it is", () => {
  expect(last("2027-01-01")).toBe("Email, today");
  expect(last("2026-12-31")).toBe("Email, yesterday");
  expect(last("2026-12-18")).toMatch(/^Email, .*18/u);
  expect(describeLastContact(null, "2027-01-01")).toBe("None yet");
});
