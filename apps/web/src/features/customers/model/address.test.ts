import type { DealSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { customersIn } from "./address.ts";
import { ana, sam, companies } from "./customers.fixtures.ts";
import { countCustomers } from "./names.ts";
import { describeOwned } from "./wording.ts";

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
