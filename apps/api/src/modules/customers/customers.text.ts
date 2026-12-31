import {
  NO_LABEL,
  NO_OWNER,
  customerKind,
  customerName,
  customerOrder,
  issueName,
  issuePriority,
  issueStatus,
  lastContact,
  priorityName,
  projectStatusName,
  relationship,
  relationshipName,
  salesRef,
  searchInput,
  statusName,
  trashItem,
} from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import { z } from "zod";
import { aDeal, dealLine } from "../deals/deals.text.ts";
import {
  filtersInWords,
  givenFilters,
  ownFields,
  ownValues,
  valuesLine,
} from "../sales-fields/by-name.rules.ts";
import { said } from "../issues/filter-by-name.rules.ts";
import { aProject } from "../projects/projects.text.ts";
import {
  activityInWords,
  olderActivity,
  toldActivity,
} from "../sales-activity/sales-activity.text.ts";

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
export const madeLabel = z.object({ text: z.string(), label: z.object({ id: z.string() }) });
export const importedSales = z.object({
  did: z.enum(["imported", "undone"]),
  text: z.string(),
  importId: z.string(),
});
export type ImportedSales = z.infer<typeof importedSales>;
export const savedSettings = z.object({ text: z.string() });
export const movedItem = z.object({ text: z.string(), item: trashItem });
export type MovedItem = z.infer<typeof movedItem>;

type Filter = Omit<
  z.infer<typeof findCustomersTool.input>,
  "kind" | "words" | "order" | "orderField"
>;
const inWords = ({
  owner = [],
  relationship: values = [],
  label = [],
  doNotContact,
  fields = [],
}: Filter) => [
  ...values.map((value) => relationshipName[value]),
  ...said(owner, { me: "Me", none: NO_OWNER }),
  ...said(label, { none: NO_LABEL }),
  ...(doNotContact === undefined
    ? []
    : [doNotContact ? "Do not contact" : "Without do not contact"]),
  ...filtersInWords(fields),
];

export function customerLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  if (toolName === "find_customers") {
    const { data: call } = findCustomersTool.input.safeParse(input);
    const { data: result } = findCustomersTool.output.safeParse(output);
    return call
      ? {
          kind: "customers",
          of: call.kind,
          query: call.words ?? null,
          filter: inWords(call),
          found: result?.total ?? null,
        }
      : null;
  }
  const { data: call } = readCustomerTool.input.safeParse(input);
  return toolName === "read_customer" && call
    ? {
        kind: "customer",
        of: call.kind,
        customer: customerName.safeParse(output).data ?? null,
        isDone: output !== undefined,
      }
    : null;
}

const didToCustomer = {
  create_customer: "created",
  change_customer: "changed",
  create_deal: "created",
  change_deal: "changed",
  close_deal: "changed",
  log_activity: "logged",
  merge_customers: "merged",
} as const;
const didWithTrash = { move_to_trash: "trashed", restore: "restored" } as const;

const savesCustomer = (tool: string): tool is keyof typeof didToCustomer => tool in didToCustomer;

export function customerChange(tool: string, output: unknown): Change | null {
  if (savesCustomer(tool)) {
    const saved = changedCustomer.safeParse(output).data;
    return {
      kind: "customer",
      did: didToCustomer[tool],
      ...(saved ?? { text: String(output), customer: null }),
    };
  }
  if (tool === "change_sales_settings") {
    const saved = savedSettings.safeParse(output).data;
    return {
      kind: "salesSettings",
      text: saved?.text ?? String(output),
      isDone: saved !== undefined,
    };
  }
  if (tool === "import_customers") {
    const { data } = importedSales.safeParse(output);
    const [said = ""] = String(output).split("\n");
    return {
      kind: "salesImport",
      ...(data ?? { did: "imported", text: said, importId: null }),
    };
  }
  if (tool === "create_label") {
    const saved = madeLabel.safeParse(output).data;
    return { kind: "label", text: saved?.text ?? String(output), isDone: saved !== undefined };
  }
  if (tool === "move_to_trash" || tool === "restore") {
    const moved = movedItem.safeParse(output).data;
    return {
      kind: "trash",
      did: didWithTrash[tool],
      ...(moved ?? { text: String(output), item: null }),
    };
  }
  return null;
}

export function customersInWords(
  output: unknown,
  how: Record<"escaped" | "oneLine", (text: string) => string>,
): string | null {
  const { escaped, oneLine } = how;
  const line = (it: FoundCustomer) =>
    [
      `- **${escaped(oneLine(it.name))}**`,
      ...(it.kind === "company"
        ? [relationshipName[it.relationship], it.domain]
        : [it.role, it.company?.name, it.emails[0], it.doNotContact ? "Do not contact" : null]
      ).flatMap((part) => (part ? [escaped(part)] : [])),
    ].join(" · ");
  const { data: found } = findCustomersTool.output.safeParse(output);
  if (found) {
    const { customers, total } = found;
    const more = total > customers.length ? `\n\nThe first ${customers.length} of ${total}.` : "";
    return customers.map(line).join("\n") + more || "It found none.";
  }
  const { data: customer } = readCustomerTool.output.safeParse(output);
  if (!customer) {
    return null;
  }
  const details =
    customer.kind === "company"
      ? [customer.about, customer.website, customer.owner, ...customer.labels]
      : [...customer.emails.slice(1), customer.phone, customer.link, customer.owner];
  const parts =
    customer.kind === "company"
      ? [
          ...customer.contacts.map(line),
          ...customer.projects.map(
            ({ name, status, issues: { done, of } }) =>
              `- **${escaped(oneLine(name))}** · ${projectStatusName.project[status]} · ${done} of ${of} issues`,
          ),
          ...customer.openIssues.issues.map(
            ({ key, title, status, priority }) =>
              `- ${key} ${escaped(oneLine(title))} · ${statusName[status]} · ${priorityName[priority]}`,
          ),
          ...(customer.openIssues.total > customer.openIssues.issues.length
            ? [`- ${customer.openIssues.total} open issues in all`]
            : []),
          ...customer.deals.map((deal) => dealLine(deal, escaped)),
          ...customer.links.map((link) =>
            "url" in link ? `- [${escaped(link.title)}](${link.url})` : `- <page:${link.pageId}>`,
          ),
        ]
      : [];
  return [
    line(customer).slice(2),
    [...details, ...valuesLine(customer.fields)]
      .flatMap((detail) => (detail ? [escaped(detail)] : []))
      .join(" · "),
    parts.join("\n"),
    activityInWords(customer.activity, how),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}
