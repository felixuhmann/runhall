import type { Contact, CreateContactInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { isContactAsSent, workplaceOf } from "./contact.ts";
import { ana, companies, ren } from "./customers.fixtures.ts";

it("places a contact at the company of their address", () => {
  expect(workplaceOf("ren@northstar.example", companies, "new")).toEqual({
    kind: "known",
    id: "Northstar",
  });
  expect(workplaceOf("ada@blue-heron.example", companies, "new")).toEqual({
    kind: "new",
    id: "new",
    name: "Blue Heron",
  });
  expect(workplaceOf("ada@gmail.com", companies, "new")).toEqual({ kind: "none" });
  expect(workplaceOf("", companies, "new")).toEqual({ kind: "none" });
});

const sent: CreateContactInput = {
  ...ren,
  emails: ["ren@northstar.example"],
  role: null,
  phone: null,
  link: null,
  company: { kind: "new", id: "new", name: "Northstar" },
  ownerId: ana.userId,
  doNotContact: false,
};
const made: Contact = {
  ...ren,
  emails: ["ren@northstar.example"],
  role: null,
  phone: null,
  link: null,
  // The server takes the one that has the domain.
  company: { id: "other", name: "Northstar" },
  owner: ana,
  doNotContact: false,
  lastContact: null,
  fields: {},
  isMain: false,
  activity: [],
};

it("knows a contact again that an earlier try made", () => {
  expect(isContactAsSent(made, sent)).toBe(true);
  expect(isContactAsSent(made, { ...sent, role: "Head of Product" })).toBe(false);
  expect(isContactAsSent(made, { ...sent, emails: [] })).toBe(false);
  expect(isContactAsSent(made, { ...sent, ownerId: null })).toBe(false);
  expect(isContactAsSent(made, { ...sent, company: { kind: "none" } })).toBe(false);
});
