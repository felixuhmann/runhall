import {
  customerKind,
  customerName,
  customerOrder,
  issueName,
  issuePriority,
  issueStatus,
  lastContact,
  relationship,
  salesRef,
  searchInput,
} from "@company/shared";
import { z } from "zod";
import { aDeal } from "../deals/deals.schemas.ts";
import { aProject } from "../projects/projects.schemas.ts";
import { olderActivity, toldActivity } from "../sales-activity/sales-activity.schemas.ts";
import { givenFilters, ownFields, ownValues } from "../sales-fields/sales-fields.schemas.ts";

const aCompany = customerName.extend({
  kind: z.literal("company"),
  website: z.string().nullable(),
  domain: z.string().nullable(),
  about: z.string().nullable(),
  relationship,
  owner: z.string().nullable(),
  labels: z.array(z.string()),
  mainContact: customerName.nullable(),
  /** How many work there. */
  contactCount: z.int(),
  dealCount: z.int(),
  lastContact: lastContact.nullable(),
  fields: ownValues,
});
const aContact = customerName.extend({
  kind: z.literal("contact"),
  role: z.string().nullable(),
  company: customerName.nullable(),
  /** The first one is the one to write to. */
  emails: z.array(z.string()),
  phone: z.string().nullable(),
  link: z.string().nullable(),
  owner: z.string().nullable(),
  doNotContact: z.boolean(),
  lastContact: lastContact.nullable(),
  fields: ownValues,
});
const anIssue = issueName.extend({
  status: issueStatus,
  priority: issuePriority,
  assignee: z.string().nullable(),
});

export const findCustomersTool = {
  input: z.object({
    kind: customerKind,
    words: searchInput.shape.query.optional(),
    owner: z.array(z.string()).optional(),
    relationship: z.array(relationship).optional(),
    label: z.array(z.string()).optional(),
    doNotContact: z.boolean().optional(),
    order: customerOrder.optional(),
    fields: givenFilters.optional(),
    orderField: z.string().optional(),
  }),
  output: z.object({
    /** How many fit, also those that are not here. */
    total: z.int(),
    /** What the team wants to know about every one of this kind. */
    ownFields,
    customers: z.array(z.discriminatedUnion("kind", [aCompany, aContact])),
  }),
};
export type FoundCustomer = z.infer<typeof findCustomersTool.output>["customers"][number];
export const readCustomerTool = {
  input: z.object({ kind: customerKind, id: z.string(), olderActivity }),
  output: z.discriminatedUnion("kind", [
    aCompany.extend({
      ownFields,
      contacts: z.array(aContact),
      projects: z.array(aProject.omit({ customer: true })),
      /** Of its projects too. `total` counts also those that are not here. */
      openIssues: z.object({ total: z.int(), issues: z.array(anIssue) }),
      deals: z.array(aDeal),
      links: z.array(
        z.union([
          /** `id` is of the link. */
          z.object({ id: z.string(), title: z.string(), pageId: z.string() }),
          z.object({ id: z.string(), title: z.string(), url: z.string() }),
        ]),
      ),
      ...toldActivity,
    }),
    aContact.extend({ ownFields, isMain: z.boolean(), ...toldActivity }),
  ]),
};
/** What a tool that saves a company, a contact, a deal or its activity gives back. */
export const changedCustomer = z.object({ text: z.string(), customer: salesRef });
export type ChangedCustomer = z.infer<typeof changedCustomer>;

export const text = z.string().nullable();
