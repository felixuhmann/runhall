import { domainOfEmail, domainOfWebsite } from "@company/shared";
import type {
  ChangeCompanyInput,
  Company,
  CompanyLine,
  CompanySummary,
  CreateCompanyInput,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { differs } from "../../platform/changes.ts";
import { Problem } from "../../platform/problem.ts";
import { fromElsewhere, inOrder, toWritten } from "../sales-activity/sales-activity.rules.ts";
import { planField } from "../sales-fields/sales-fields.service.ts";
import type { FieldPlan } from "../sales-fields/sales-fields.service.ts";
import type { CompanyEvent, CompanyRow, CompanyValues } from "./activity.schemas.ts";
import {
  toContactSummary,
  together,
  alreadyKnown,
  checkOwner,
  newsOf,
  alone,
  labelEvent,
  isLinked,
} from "./customers.service.ts";
import type { Target } from "./customers.service.ts";

const toCompanySummary = ({ trashedAt: _, ...summary }: CompanyRow): CompanySummary => summary;

/**
 * One in Trash gives the same answer as one that is missing. The ID of one that was merged leads to
 * the one that stayed.
 */
export async function liveCompany(
  { companies }: WorkspaceRecords,
  id: string,
): Promise<CompanyRow> {
  const row = await companies.now(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

/** What happened to a company, its deals and its projects, and what was written about them. */
export async function activityOfCompany(
  { companies, deals, projects, salesActivity, workspaces }: WorkspaceRecords,
  id: string,
): Promise<Array<CompanyLine>> {
  return inOrder(
    [
      ...(await companies.activity(id)),
      ...toWritten(await salesActivity.of({ kind: "company", id })),
      ...fromElsewhere(
        await deals.activityFor(id),
        await salesActivity.ofDealsFor(id),
        await deals.ofCompany(id),
        await projects.updatesFor(id),
      ),
    ],
    await workspaces.timeZone(),
  );
}

export async function describeCompany(
  records: WorkspaceRecords,
  given: string,
  actor: Actor,
): Promise<Company> {
  const { companies, contacts, salesActivity, threads } = records;
  const row = await liveCompany(records, given);
  const { id } = row;
  return {
    ...toCompanySummary(row),
    contacts: (await contacts.ofCompany(id)).map(toContactSummary),
    links: await companies.links(id),
    activity: await activityOfCompany(records, id),
    threads: await threads.workOn({ kind: "company", id }),
    ...(await salesActivity.followed({ kind: "company", id }, actor.id)),
  };
}

export function listCompanies(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<CompanySummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.companies.live()).map(toCompanySummary),
  );
}
export const readCompany = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
): Promise<Company> =>
  enter(database, together(actor, workspaceId), ({ records }) =>
    describeCompany(records, id, actor),
  );

/** The domain of a website, which nobody else may have. */
async function claimedDomain(
  { companies }: WorkspaceRecords,
  website: string | null,
  id: string,
): Promise<string | null> {
  const domain = website && domainOfWebsite(website);
  const holder = domain && (await companies.withDomain(domain));
  if (holder && holder.id !== id) {
    throw alreadyKnown("company", holder);
  }
  return domain;
}
/** The first domain of these addresses that no other company has. */
async function freeDomain({ companies }: WorkspaceRecords, emails: Array<string>, id: string) {
  for (const email of emails) {
    const domain = domainOfEmail(email);
    const holder = domain && (await companies.withDomain(domain));
    if (domain && (!holder || holder.id === id)) {
      return domain;
    }
  }
  return null;
}
/** A company that nothing recognizes yet gets the domain of the first address that arrives. */
export async function adoptDomain(records: WorkspaceRecords, id: string, emails: Array<string>) {
  const company = await records.companies.find(id);
  if (company?.domain === null) {
    const domain = await freeDomain(records, emails, id);
    if (domain) {
      await records.companies.change(id, { domain });
    }
  }
}

export async function checkCompany(
  records: WorkspaceRecords,
  { id, website, ownerId, labelIds }: CreateCompanyInput,
): Promise<string | null> {
  const domain = await claimedDomain(records, website, id);
  await checkOwner(records, ownerId);
  const all = new Set((await records.labels.all()).map((label) => label.id));
  if (!labelIds.every((labelId) => all.has(labelId))) {
    throw new Problem("invalid");
  }
  return domain;
}

/**
 * Makes a company, or finds what the same request made before. It looks for that first, because the
 * owner can have left since. Needs the workspace alone.
 */
export async function addCompany(
  records: WorkspaceRecords,
  by: Signer,
  input: CreateCompanyInput,
): Promise<void> {
  const { companies } = records;
  const known = await companies.now(input.id);
  if (known && !known.trashedAt) {
    return;
  }
  if (known) {
    throw new Problem("already_created");
  }
  const { labelIds, ...values } = input;
  const domain = await checkCompany(records, input);
  if (!(await companies.create({ ...values, domain, mainContactId: null }))) {
    throw new Problem("already_created");
  }
  await companies.record(by, input.id, { kind: "created", detail: {} });
  const about = { kind: "company", id: input.id } as const;
  await records.salesActivity.follow(about, [by.id], 0);
  if (input.ownerId !== null && input.ownerId !== by.id) {
    const event = { kind: "owner", detail: { from: null, to: input.ownerId } } as const;
    await companies.record(by, input.id, event, await newsOf(records, about, event));
  }
  for (const labelId of new Set(labelIds)) {
    await companies.setLabel(input.id, labelId, true);
  }
}
export const createCompany = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: CreateCompanyInput,
): Promise<Company> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await addCompany(records, byPerson(actor), input);
    return describeCompany(records, input.id, actor);
  });

type CompanyChange<Property extends ChangeCompanyInput["property"]> = Extract<
  ChangeCompanyInput,
  { property: Property }
>;
export interface CompanyPlan {
  row: CompanyRow;
  values: Partial<CompanyValues>;
  events: Array<CompanyEvent>;
  part: CompanyChange<"label" | "link" | "unlink"> | null;
  field: FieldPlan | null;
}

/**
 * What it takes to change a company, or null when it is so already. It writes nothing. Needs the
 * workspace alone and the row as it is then.
 */
export async function planCompanyChange(
  records: WorkspaceRecords,
  row: CompanyRow,
  input: ChangeCompanyInput,
): Promise<CompanyPlan | null> {
  if (input.property === "label") {
    const event = await labelEvent(records, row.labels, input);
    return event && { row, values: {}, events: [event], part: input, field: null };
  }
  if (input.property === "field") {
    const field = await planField(records, "company", row.fields, input);
    return field && { row, values: {}, events: [field.event], part: null, field };
  }
  if (input.property === "link" || input.property === "unlink") {
    const links = await records.companies.links(row.id);
    const isSo =
      input.property === "link"
        ? await isLinked(records, links, input.to)
        : !links.some(({ id }) => id === input.id);
    return isSo ? null : { row, values: {}, events: [], part: input, field: null };
  }
  const { property: kind, from, to } = input;
  const now = {
    ...row,
    owner: row.owner?.userId ?? null,
    mainContact: row.mainContact?.id ?? null,
  }[kind];
  if (!differs(now, from, to)) {
    return null;
  }
  const plan = (values: CompanyPlan["values"], event: CompanyEvent): CompanyPlan => ({
    row,
    values,
    events: [event],
    part: null,
    field: null,
  });
  switch (kind) {
    case "owner":
      await checkOwner(records, to);
      return plan({ ownerId: to }, { kind, detail: { from, to } });
    case "mainContact":
      if (to !== null && !(await records.contacts.ofCompany(row.id)).some(({ id }) => id === to)) {
        throw new Problem("invalid");
      }
      return plan({ mainContactId: to }, { kind, detail: { from, to } });
    case "website": {
      const emails = (await records.contacts.ofCompany(row.id)).flatMap((it) => it.emails);
      const domain =
        (await claimedDomain(records, to, row.id)) ?? (await freeDomain(records, emails, row.id));
      return plan({ website: to, domain }, { kind, detail: { from, to } });
    }
    case "name":
      return plan({ name: to }, { kind, detail: { from, to } });
    case "about":
      return plan({ about: to }, { kind, detail: { from, to } });
    case "relationship":
      return plan({ relationship: to }, { kind, detail: { from, to } });
  }
}

export async function saveCompanyChange(
  records: WorkspaceRecords,
  by: Signer,
  { row: { id }, values, events, part, field }: CompanyPlan,
) {
  const { companies } = records;
  if (Object.keys(values).length > 0) {
    await companies.change(id, values);
  }
  for (const event of events) {
    await companies.record(by, id, event, await newsOf(records, { kind: "company", id }, event));
  }
  if (part?.property === "label") {
    await companies.setLabel(id, part.labelId, part.isOn);
  }
  if (part?.property === "link") {
    await companies.addLink(id, part.to);
  }
  if (part?.property === "unlink") {
    await companies.removeLink(id, part.id);
  }
  if (field) {
    await records.fields.set(id, field.field, field.to);
  }
}
export const changeCompany = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
  input: ChangeCompanyInput,
): Promise<Company> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    const plan = await planCompanyChange(records, await liveCompany(records, id), input);
    if (plan) {
      await saveCompanyChange(records, byPerson(actor), plan);
    }
    return describeCompany(records, id, actor);
  });
