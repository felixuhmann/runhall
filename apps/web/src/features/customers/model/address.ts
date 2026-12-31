import { companyFilter, contactFilter } from "@company/shared";
import type {
  CompanySummary,
  CustomerOrder,
  SalesKind,
  SalesRef,
  CustomerKind,
} from "@company/shared";
import { parseAsString, parseAsStringLiteral } from "nuqs";
import { fieldFilters } from "@/features/sales-fields/model/fields";
import { listOf } from "@/lib/address";
import { manyCustomers } from "./names.ts";

export const salesPath = (workspaceId: string) => `/w/${workspaceId}/sales`;
export const importPath = (workspaceId: string, importId: string) =>
  `${salesPath(workspaceId)}/imports/${importId}`;
export const renewalsPath = (workspaceId: string) => `${salesPath(workspaceId)}/renewals`;
export const reportsPath = (workspaceId: string) => `${salesPath(workspaceId)}/reports`;
export const salesTrashPath = (workspaceId: string) => `${salesPath(workspaceId)}/trash`;
export const customersPath = (workspaceId: string, kind: SalesKind, view: View = "all") =>
  `${salesPath(workspaceId)}/${manyCustomers[kind]}${view === "all" ? "" : `?view=${view}`}`;
export const newImportPath = (workspaceId: string, kind: SalesKind) =>
  `${customersPath(workspaceId, kind)}/import`;
export const customerPath = (workspaceId: string, { kind, id }: Pick<SalesRef, "kind" | "id">) =>
  `${customersPath(workspaceId, kind)}/${id}`;

export const views = ["all", "mine"] as const;
export type View = (typeof views)[number];
export const customerViewName: Record<SalesKind, Record<View, string>> = {
  deal: { all: "Deals", mine: "My deals" },
  company: { all: "Companies", mine: "My companies" },
  contact: { all: "Contacts", mine: "My contacts" },
};

export const customerOrderName: Record<CustomerOrder, string> = {
  name: "Name",
  lastContact: "Last contact",
};
export const list = {
  view: parseAsStringLiteral(views).withDefault("all"),
  find: parseAsString.withDefault(""),
  /** The name, or the ID of a field. */
  order: parseAsString.withDefault("name"),
};
const { relationship, owner, label } = companyFilter.shape;
export const companyAddress = {
  ...list,
  relationship: listOf(relationship.element),
  owner: listOf(owner.element),
  label: listOf(label.element),
  fields: fieldFilters,
};
export const contactAddress = {
  ...list,
  owner: listOf(contactFilter.shape.owner.element),
  contact: listOf(contactFilter.shape.contact.element),
  fields: fieldFilters,
};

/** Those of a view. `mine` are the ones that this person owns. */
export const customersIn = <Row extends Pick<CompanySummary, "owner">>(
  view: View,
  rows: Array<Row>,
  userId: string,
) => (view === "mine" ? rows.filter((row) => row.owner?.userId === userId) : rows);

export const trailTo = (workspaceId: string, kind: CustomerKind) => [
  { label: "Sales", to: salesPath(workspaceId) },
  { label: customerViewName[kind].all, to: customersPath(workspaceId, kind) },
];
