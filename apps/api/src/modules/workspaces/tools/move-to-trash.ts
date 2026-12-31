import { TRASH_DAYS, issueKey, salesKind, uuid } from "@company/shared";
import type { TrashItem } from "@company/shared";
import { z } from "zod";
import type { Signer } from "../../../database/actors.ts";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { setCustomerTrashed, trashedCustomers } from "../../customers/trash.service.ts";
import { issueNumberIn } from "../../issues/by-name.service.ts";
import { setIssueTrashed } from "../../issues/issues.service.ts";
import { recordsOf, setProjectTrashed } from "../../projects/projects.service.ts";
import { prepared } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { ended, listOf } from "../../tools/wording.text.ts";
import type { MovedItem } from "../trash.schemas.ts";

const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
const refused = (why: string) => `${why} Nothing was changed.`;
const kinds = z.enum([...salesKind.options, "issue", "project", "objective"]);
type Kind = z.infer<typeof kinds>;
const input = z.object({ kind: kinds, id: z.string() });

interface Named {
  id: string;
  name: string;
}
interface Found {
  item: TrashItem;
  isTrashed: boolean;
  /** Moves it, with all that goes along. */
  move: (by: Signer, isTrashed: boolean) => Promise<void>;
  /** The contacts and deals that a company takes along or brings back. */
  along: Array<Named>;
  /** The company in Trash that has to come back first. */
  first: Named | null;
  /** What a move leaves as it is. The contacts and deals have a line of their own. */
  stays: string | null;
}
/** What has this ID, or the issue with this key. Also in Trash. */
async function find(records: WorkspaceRecords, kind: Kind, given: string): Promise<Found | null> {
  if (kind === "issue") {
    const prefix = await records.issues.prefix();
    const number = issueNumberIn(given, prefix);
    const row = number === null ? undefined : await records.issues.find({ number });
    return row
      ? {
          item: { kind, number: row.number, key: issueKey(prefix, row.number), title: row.title },
          isTrashed: row.trashedAt !== null,
          along: [],
          first: null,
          stays: (await records.issues.relations(row.number)).some(({ side }) => side === "child")
            ? "Its sub-issues"
            : null,
          move: (by, to) => setIssueTrashed(records, by, row.number, to),
        }
      : null;
  }
  const { data: id } = uuid.safeParse(given.trim());
  if (id === undefined) {
    return null;
  }
  const { companies, contacts, deals } = records;
  const isCustomer = kind === "company" || kind === "contact" || kind === "deal";
  const row = await (
    isCustomer
      ? { company: companies, contact: contacts, deal: deals }[kind]
      : recordsOf(records, kind)
  ).find(id);
  if (!row) {
    return null;
  }
  const isTrashed = row.trashedAt !== null;
  const along =
    kind !== "company"
      ? []
      : isTrashed
        ? [...(await contacts.trashed()), ...(await deals.trashed())].filter(
            ({ withCompany }) => withCompany?.id === id,
          )
        : [...(await contacts.ofCompany(id)), ...(await deals.ofCompany(id))];
  const isCustomerOfWork =
    kind === "company" && (await companies.ofWork()).some((company) => company.id === id);
  const deal = kind === "deal" ? await deals.find(id) : undefined;
  const hasFollowUps =
    deal !== undefined && (await records.issues.ofCustomer({ dealId: deal.id })).length > 0;
  const customer = deal && (await companies.find(deal.company.id));
  return {
    item: { kind, id, name: row.name },
    isTrashed,
    along: along.map(({ id: otherId, name }) => ({ id: otherId, name })),
    stays: isCustomerOfWork
      ? "Its projects and issues, without this customer until it is restored"
      : hasFollowUps
        ? "Its follow-ups, without this deal until it is restored"
        : (STAYS[kind] ?? null),
    first: customer?.trashedAt ? customer : null,
    move: (by, to) =>
      isCustomer
        ? setCustomerTrashed(records, by, { kind, id }, to)
        : setProjectTrashed(records, by, { kind, id }, to),
  };
}

/** What of this kind is in Trash, so that an agent can name it. */
async function inTrash(records: WorkspaceRecords, kind: Kind): Promise<Array<string>> {
  if (kind === "issue") {
    const prefix = await records.issues.prefix();
    return (await records.issues.trashed()).map(
      ({ number, title }) => `${issueKey(prefix, number)} ${title}`,
    );
  }
  const all = [...(await trashedCustomers(records)), ...(await records.projects.trashed())];
  return all.flatMap((item) => (item.kind === kind ? [`${item.name} (${item.id})`] : []));
}

const FINDERS: Record<Kind, string> = {
  company: "find_customers",
  contact: "find_customers",
  deal: "find_deals",
  issue: "find_issues",
  project: "find_projects",
  objective: "find_projects",
};
const called = (item: TrashItem) =>
  item.kind === "issue"
    ? `the issue ${item.key} “${item.title}”`
    : `the ${item.kind} “${item.name}”`;
const STAYS: Partial<Record<Kind, string>> = {
  project: "Its issues and its pages",
  objective: "Its projects and its home page",
};
const NAMED = 20;
const namesOf = (named: Array<Named>) =>
  named.length > NAMED
    ? `${named.length}: ${listOf([...named.slice(0, NAMED).map(({ name }) => name), "others"])}`
    : listOf(named.map(({ name }) => name));

const plan =
  (isTrashed: boolean) =>
  async (call: Call, { kind, id }: z.output<typeof input>): Promise<Approvable | string> => {
    const { records } = call;
    const found = await find(records, kind, id);
    if (!found && isTrashed) {
      return refused(`There is no ${kind} “${id}”. Look with ${FINDERS[kind]}.`);
    }
    if (!found) {
      const items = await inTrash(records, kind);
      return refused(
        `There is no ${kind} “${id}” in Trash. ${items.length > 0 ? `In Trash are ${listOf(items)}.` : `No ${kind} is there.`}`,
      );
    }
    const { item, along, first, stays, move } = found;
    const name = called(item);
    if (found.isTrashed === isTrashed) {
      return refused(`This ${kind} is ${isTrashed ? "in Trash already" : "not in Trash"}.`);
    }
    if (first && !isTrashed) {
      return refused(
        `Its customer “${first.name}” (${first.id}) is in Trash. Restore that company first.`,
      );
    }
    return {
      title: isTrashed ? `Move ${name} to Trash` : `Restore ${name}`,
      content: {
        kind: "fields",
        fields: [
          ...(along.length > 0
            ? [{ name: isTrashed ? "Goes along" : "Comes back too", value: namesOf(along) }]
            : []),
          ...(isTrashed && stays ? [{ name: "Stays", value: stays }] : []),
          ...(isTrashed
            ? [{ name: "In Trash", value: `${TRASH_DAYS} days. Anyone can restore it there.` }]
            : []),
        ],
      },
      plan: { ids: along.map((other) => other.id) },
      run: async () => {
        await move(signerOf(call), isTrashed);
        const others = along.length > 0 ? ` with ${namesOf(along)}` : "";
        const output: MovedItem = {
          text: ended(isTrashed ? `Moved ${name} to Trash${others}` : `Restored ${name}${others}`),
          item,
        };
        return { output, isDone: true };
      },
    };
  };

/** They start on Ask, because everyone loses sight of what goes. */
export const trashTools = {
  move_to_trash: writes({
    setting: {
      title: "Move to Trash",
      about: "Moves companies, contacts, deals, issues, projects and objectives there for 30 days.",
    },
    description:
      "Moves a company, contact, deal, issue, project or objective to Trash for everyone, under your name. After 30 days it is deleted for good. A company takes its contacts and deals along. id is an ID from find_customers, find_deals or find_projects, or the key of an issue, such as FOR-12. Do it only when someone asks for it. To finish work, change its status instead.",
    input,
    // Nobody adds a contact or a deal to a company while it goes.
    exclusive: () => true,
    ...prepared(plan(true)),
  }),
  restore: writes({
    setting: {
      title: "Restore from Trash",
      about: "Brings back companies, contacts, deals, issues, projects and objectives.",
    },
    description:
      "Brings back a company, contact, deal, issue, project or objective from Trash, under your name. A company brings back the contacts and deals that went with it. A deal needs its company, so restore that first. id is as for move_to_trash. With an ID that is not there, the answer says what of this kind is in Trash.",
    input,
    exclusive: () => true,
    ...prepared(plan(false)),
  }),
};
