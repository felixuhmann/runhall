import type {
  ActivityTarget,
  ContactSummary,
  CustomerKind,
  CustomerName,
  Label,
  LinkTarget,
  WorkLink,
} from "@company/shared";
import type { Actor } from "../../app/runtime.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { DealEvent } from "../deals/deals.schemas.ts";
import type { CompanyEvent, CompanyRow, ContactRow } from "./activity.schemas.ts";

export interface Target {
  workspaceId: string;
  id: string;
}

export const toContactSummary = ({
  trashedAt: _,
  companyId: __,
  isMain: ___,
  ...summary
}: ContactRow): ContactSummary => summary;

/** Whoever writes about customers has the workspace alone, as for projects. */
export const alone = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, lock: true }) as const;
export const together = (actor: Actor, workspaceId: string) =>
  ({ userId: actor.id, workspaceId, isSnapshot: true }) as const;

/** The company that someone chose as a customer. Needs either workspace lock, so that it stays. */
export async function chosenCustomer(
  { companies }: WorkspaceRecords,
  id: string | null,
): Promise<CustomerName | null> {
  const company = id === null ? null : await companies.find(id);
  if (company === undefined || company?.trashedAt) {
    throw new Problem("invalid");
  }
  return company && { id: company.id, name: company.name };
}

/**
 * The number of a change among the news of a company or deal, or null when it is none. Whoever
 * becomes the owner hears of it and follows from then on. Needs the workspace alone.
 */
export async function newsOf(
  { salesActivity }: WorkspaceRecords,
  about: ActivityTarget,
  event: CompanyEvent | DealEvent,
): Promise<number | null> {
  if (event.kind !== "owner" || event.detail.to === null) {
    return null;
  }
  const position = await salesActivity.nextNews(about);
  await salesActivity.follow(about, [event.detail.to], position - 1);
  return position;
}

/** Needs the workspace alone, so that nobody chosen here can go in between. */
export async function checkOwner(records: WorkspaceRecords, userId: string | null) {
  if (userId !== null && !(await records.members.find(userId))) {
    throw new Problem("invalid");
  }
}
export const alreadyKnown = (
  kind: CustomerKind,
  { id, name, trashedAt }: CompanyRow | ContactRow,
) => new Problem("already_known", { known: { kind, id, name, isTrashed: trashedAt !== null } });

/** Whether this link is among those of now. Only what whoever acts can open can be linked. */
export async function isLinked(
  { pages }: WorkspaceRecords,
  links: Array<WorkLink>,
  to: LinkTarget,
): Promise<boolean> {
  if (to.kind === "page") {
    const page = await pages.find(to.pageId);
    if (!page || page.trashedAt) {
      throw new Problem("invalid");
    }
    return links.some((link) => link.kind === "page" && link.pageId === to.pageId);
  }
  const known = links.find((link) => link.kind === "web" && link.url === to.url);
  if (known && known.title !== to.title) {
    throw new Problem("changed_elsewhere");
  }
  return known !== undefined;
}

/** What to say of a label that goes on or comes off, or null when it is so already. */
export async function labelEvent(
  { labels }: WorkspaceRecords,
  now: Array<Label>,
  { labelId, isOn }: { labelId: string; isOn: boolean },
) {
  if (now.some(({ id }) => id === labelId) === isOn) {
    return null;
  }
  const label = (await labels.all()).find(({ id }) => id === labelId);
  if (!label) {
    throw new Problem("invalid");
  }
  return { kind: "label", detail: { label, added: isOn } } as const;
}
