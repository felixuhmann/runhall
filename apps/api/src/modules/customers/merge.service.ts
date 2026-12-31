import { createHash } from "node:crypto";
import { fieldTarget } from "@company/shared";
import type {
  Company,
  Contact,
  CustomerKind,
  MergeInput,
  MergePreview,
  MergeProperty,
  SalesField,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { adoptDomain, describeCompany, liveCompany } from "./companies.service.ts";
import { describeContact, leaveCompany, liveContact } from "./contacts.service.ts";
import { alone, together } from "./customers.service.ts";
import { companyProperties, contactProperties, takenKeys } from "./merge.rules.ts";

interface Two {
  /** The one that stays. */
  id: string;
  otherId: string;
}
type Target = Two & { workspaceId: string };
interface Merge {
  preview: MergePreview;
  /** `take` are the properties for which the value of the other one counts. Needs the workspace alone. */
  save: (by: Signer, take: Array<string>) => Promise<void>;
}

const stateOf = (properties: Array<MergeProperty>) =>
  createHash("sha256").update(JSON.stringify(properties)).digest("hex");
function taking(properties: Array<MergeProperty>, fields: Array<SalesField>, take: Array<string>) {
  const taken = takenKeys(properties, take);
  if (!taken) {
    throw new Problem("invalid");
  }
  return {
    has: (key: string) => taken.has(key),
    fieldIds: fields.flatMap(({ id }) => (taken.has(fieldTarget(id)) ? [id] : [])),
  };
}
const fieldsOf = async ({ fields }: WorkspaceRecords, kind: CustomerKind) =>
  (await fields.all()).filter((field) => field.kind === kind);

async function companyMerge(records: WorkspaceRecords, { id, otherId }: Two): Promise<Merge> {
  const { companies, issues, merges, threads } = records;
  const [stays, other] = [await liveCompany(records, id), await liveCompany(records, otherId)];
  if (stays.id === other.id) {
    throw new Problem("invalid");
  }
  const fields = await fieldsOf(records, "company");
  const properties = companyProperties({ stays, other }, fields);
  const [kept, given] = [
    await threads.workOn({ kind: "company", id: stays.id }),
    await threads.workOn({ kind: "company", id: other.id }),
  ];
  return {
    preview: {
      stays: { id: stays.id, name: stays.name },
      other: { id: other.id, name: other.name },
      properties,
      moves: await merges.ofCompany(other.id),
      agents: given
        .filter(({ agent }) => kept.some((thread) => thread.agent.id === agent.id))
        .map(({ agent }) => agent.name),
      state: stateOf(properties),
    },
    save: async (by, take) => {
      const { has, fieldIds } = taking(properties, fields, take);
      const domain = has("website") ? other.domain : (stays.domain ?? other.domain);
      const gone = [stays.domain, other.domain].find((it) => it !== null && it !== domain);
      await merges.companies({ staysId: stays.id, otherId: other.id, fieldIds }, gone ?? null);
      await companies.change(stays.id, {
        domain,
        ...(has("name") && { name: other.name }),
        ...(has("website") && { website: other.website }),
        ...(has("about") && { about: other.about }),
        ...(has("relationship") && { relationship: other.relationship }),
        ...(has("owner") && { ownerId: other.owner?.userId ?? null }),
        ...(has("mainContact") && { mainContactId: other.mainContact?.id ?? null }),
      });
      await companies.record(by, stays.id, {
        kind: "merged",
        detail: { name: has("name") ? stays.name : other.name },
      });
      await issues.touch(await issues.ofCustomer({ companyId: stays.id }));
    },
  };
}

async function contactMerge(records: WorkspaceRecords, { id, otherId }: Two): Promise<Merge> {
  const { contacts, merges } = records;
  const [stays, other] = [await liveContact(records, id), await liveContact(records, otherId)];
  if (stays.id === other.id) {
    throw new Problem("invalid");
  }
  const fields = await fieldsOf(records, "contact");
  const properties = contactProperties({ stays, other }, fields);
  return {
    preview: {
      stays: { id: stays.id, name: stays.name },
      other: { id: other.id, name: other.name },
      properties,
      moves: await merges.ofContact(other.id),
      agents: [],
      state: stateOf(properties),
    },
    save: async (by, take) => {
      const { has, fieldIds } = taking(properties, fields, take);
      const companyId = has("company") ? other.companyId : (stays.companyId ?? other.companyId);
      for (const row of [stays, other]) {
        if (row.companyId !== companyId) {
          await leaveCompany(records, by, row);
        }
      }
      await contacts.change(stays.id, {
        companyId,
        doNotContact: stays.doNotContact || other.doNotContact,
        ...(has("name") && { name: other.name }),
        ...(has("role") && { role: other.role }),
        ...(has("phone") && { phone: other.phone }),
        ...(has("link") && { link: other.link }),
        ...(has("owner") && { ownerId: other.owner?.userId ?? null }),
      });
      const [first = null] = has("email") ? other.emails : stays.emails;
      await merges.contacts({ staysId: stays.id, otherId: other.id, fieldIds }, first);
      await contacts.record(by, stays.id, {
        kind: "merged",
        detail: { name: has("name") ? stays.name : other.name },
      });
      if (companyId !== null) {
        await adoptDomain(records, companyId, [...stays.emails, ...other.emails]);
      }
    },
  };
}

/** What becomes of two companies or two contacts, and how to do it. */
export const mergeOf = (records: WorkspaceRecords, kind: CustomerKind, two: Two): Promise<Merge> =>
  kind === "company" ? companyMerge(records, two) : contactMerge(records, two);

export const previewMerge = (
  { database }: Runtime,
  actor: Actor,
  kind: CustomerKind,
  { workspaceId, ...two }: Target,
): Promise<MergePreview> =>
  enter(
    database,
    together(actor, workspaceId),
    async ({ records }) => (await mergeOf(records, kind, two)).preview,
  );

/** Merges the two unless they are one already, so that a repeated request changes nothing. */
async function mergeOnce(
  records: WorkspaceRecords,
  actor: Actor,
  kind: CustomerKind,
  two: Two,
  { take, state }: MergeInput,
) {
  const { now } = kind === "company" ? records.companies : records.contacts;
  const [stays, other] = [await now(two.id), await now(two.otherId)];
  if (two.id !== two.otherId && stays && stays.id === other?.id) {
    return;
  }
  const { preview, save } = await mergeOf(records, kind, two);
  if (preview.state !== state) {
    throw new Problem("changed_elsewhere");
  }
  await save(byPerson(actor), take);
}
export const mergeCompanies = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...two }: Target,
  input: MergeInput,
): Promise<Company> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await mergeOnce(records, actor, "company", two, input);
    return describeCompany(records, two.id, actor);
  });
export const mergeContacts = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, ...two }: Target,
  input: MergeInput,
): Promise<Contact> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await mergeOnce(records, actor, "contact", two, input);
    return describeContact(records, two.id);
  });
