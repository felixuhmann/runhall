import {
  NO_LABEL,
  NO_OWNER,
  customerName,
  priorityName,
  projectStatusName,
  relationshipName,
  statusName,
  healthName,
} from "@company/shared";
import type {
  Change,
  Lookup,
  CompanyActivity,
  CompanyLine,
  CompanySummary,
  ContactActivity,
  ContactSummary,
  Currency,
  FieldChange,
  RequestContent,
  SalesField,
} from "@company/shared";
import type { z } from "zod";
import { isProblem } from "../../platform/problem.ts";
import { dealLine, inOneLine, inWords } from "../deals/deals.text.ts";
import { madeLabel } from "../issues/issues.schemas.ts";
import type { ToldLine } from "../sales-activity/sales-activity.schemas.ts";
import { activityInWords, toldOf } from "../sales-activity/sales-activity.text.ts";
import { savedSettings } from "../sales-fields/sales-fields.schemas.ts";
import {
  filtersInWords,
  valuesLine,
  describeValues,
  fieldInWords,
} from "../sales-fields/sales-fields.text.ts";
import { importedSales } from "../sales-import/sales-import.schemas.ts";
import { said } from "../tools/wording.text.ts";
import { movedItem } from "../workspaces/trash.schemas.ts";
import { didWithTrash } from "../workspaces/trash.text.ts";
import { findCustomersTool, readCustomerTool, changedCustomer } from "./customers.schemas.ts";
import type { FoundCustomer } from "./customers.schemas.ts";

type Filter = Omit<
  z.infer<typeof findCustomersTool.input>,
  "kind" | "words" | "order" | "orderField"
>;
const filterInWords = ({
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
          filter: filterInWords(call),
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

/** What stays when one with projects, issues or follow-ups goes to Trash. */
export const STAYS = {
  company: "Its projects and issues, without this customer until it is restored",
  deal: "Its follow-ups, without this deal until it is restored",
};

const didToCustomer = {
  create_customer: "created",
  change_customer: "changed",
  create_deal: "created",
  change_deal: "changed",
  close_deal: "changed",
  log_activity: "logged",
  merge_customers: "merged",
} as const;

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

export type Fields = Extract<RequestContent, { kind: "fields" }>["fields"];

/** `own` are the fields of companies. */
export const companyForModel = (
  {
    id,
    name,
    website,
    domain,
    about,
    relationship: now,
    owner,
    labels,
    mainContact,
    contactCount,
    dealCount,
    lastContact,
    fields,
  }: CompanySummary,
  own: Array<SalesField>,
) => ({
  kind: "company" as const,
  id,
  name,
  website,
  domain,
  about,
  relationship: now,
  owner: owner?.name ?? null,
  labels: labels.map((label) => label.name),
  mainContact,
  contactCount,
  dealCount,
  lastContact,
  fields: describeValues(fields, own),
});
/** `own` are the fields of contacts. */
export const contactForModel = (
  {
    id,
    name,
    role,
    company,
    emails,
    phone,
    link,
    owner,
    doNotContact,
    lastContact,
    fields,
  }: ContactSummary,
  own: Array<SalesField>,
) => ({
  kind: "contact" as const,
  id,
  name,
  role,
  company,
  emails,
  phone,
  link,
  owner: owner?.name ?? null,
  doNotContact,
  lastContact,
  fields: describeValues(fields, own),
});

/** Why something cannot be saved. Whoever has a domain or an address is named, to go on with. */
export function whyNot(error: unknown, otherwise: string): string {
  if (!isProblem(error)) {
    throw error;
  }
  const { known } = error;
  if (!known) {
    return otherwise;
  }
  const what = known.kind === "company" ? "domain" : "email address";
  const { kind, name, id, isTrashed } = known;
  return `The ${kind} “${name}” (${id}) has this ${what} already.${isTrashed ? " It is in Trash. Bring it back with restore instead." : " Use that one."}`;
}

export const PROPERTY = {
  name: "Name",
  website: "Website",
  about: "About",
  relationship: "Relationship",
  owner: "Owner",
  mainContact: "Main contact",
  role: "Role",
  company: "Company",
  phone: "Phone",
  link: "Link",
  email: "Email",
  doNotContact: "Do not contact",
};
const say = (value: string | boolean | null) =>
  value === null ? "None" : typeof value === "boolean" ? (value ? "Yes" : "No") : value;
export const line = (name: string, from: string | boolean | null, to: string | boolean | null) => [
  { name, value: `${say(from)} → ${say(to)}` },
];
export const fieldLine = ({ field, from, to }: FieldChange) => {
  const shown = (value: typeof from) => (value === null ? null : fieldInWords(value));
  return line(field.name, shown(from), shown(to));
};

const called = (other: { name: string | null } | null) => other && (other.name ?? "deleted");

/** What happened to a company or a contact, as its activity says it. */
export function sayChange(change: CompanyActivity | ContactActivity): string {
  switch (change.kind) {
    case "created":
      return "Created";
    case "imported":
      return `Imported from ${change.file}`;
    case "merged":
      return `${change.name} was merged into it`;
    case "trashed":
      return "Moved to Trash";
    case "restored":
      return "Restored";
    case "owner_left":
      return `Owner ${change.who.name} left the workspace`;
    case "label":
      return `${change.added ? "Adds" : "Removes"} the label ${change.label.name}`;
    case "owner":
    case "mainContact":
    case "company":
      return line(PROPERTY[change.kind], called(change.from), called(change.to))
        .map(inOneLine)
        .join("");
    case "relationship":
      return line(PROPERTY[change.kind], relationshipName[change.from], relationshipName[change.to])
        .map(inOneLine)
        .join("");
    case "field":
      return fieldLine(change).map(inOneLine).join("");
    default:
      return line(PROPERTY[change.kind], change.from, change.to).map(inOneLine).join("");
  }
}
export function toldOfCompany(it: CompanyLine, currencyNow: Currency): Array<ToldLine> {
  if (it.kind === "deal") {
    return toldOf(it.line, (change) => inOneLine(inWords(change, currencyNow)), {
      kind: "deal",
      ...it.deal,
    });
  }
  if (it.kind === "update") {
    const { at, by, project, health, body } = it;
    const what = `Update of the project ${project.name}, ${healthName[health]}`;
    return [{ at, by: by.name, what, text: body }];
  }
  return toldOf(it, sayChange);
}
