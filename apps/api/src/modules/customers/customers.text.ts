import {
  NO_LABEL,
  NO_OWNER,
  customerName,
  priorityName,
  projectStatusName,
  relationshipName,
  statusName,
} from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import type { z } from "zod";
import { dealLine } from "../deals/deals.text.ts";
import { madeLabel } from "../issues/issues.schemas.ts";
import { activityInWords } from "../sales-activity/sales-activity.text.ts";
import { savedSettings } from "../sales-fields/sales-fields.schemas.ts";
import { filtersInWords, valuesLine } from "../sales-fields/sales-fields.text.ts";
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
