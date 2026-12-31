import { uuid } from "@company/shared";
import type { DealStage, DealSummary } from "@company/shared";
import type { Reader } from "../../database/actors.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { noCustomerCalled } from "../customers/by-name.rules.ts";
import { customerWith } from "../customers/by-name.service.ts";
import { noneCalled } from "../tools/wording.text.ts";
import { filterOfPeople } from "../workspaces/people-by-name.rules.ts";
import type { DealRow } from "./deals.schemas.ts";

/** The stage with this name, or why it is not there. */
export const stageCalled = (stages: Array<DealStage>, name: string): DealStage | string =>
  stages.find((it) => it.name.toLowerCase() === name.trim().toLowerCase()) ??
  noneCalled(
    name,
    ["stage", "stages"],
    stages.map((it) => it.name),
  );
export function stagesCalled(
  stages: Array<DealStage>,
  names: Array<string>,
): Array<DealStage> | string {
  const found: Array<DealStage> = [];
  for (const name of names) {
    const stage = stageCalled(stages, name);
    if (typeof stage === "string") {
      return stage;
    }
    found.push(stage);
  }
  return found;
}

/**
 * Who `me` is for a reader, and the owners with these names, or why one is not there. Whoever has
 * left still owns what they won or lost.
 */
export async function ownersCalled(
  { records }: Pick<Entry, "records">,
  reader: Reader,
  deals: Array<DealSummary>,
  names: Array<string>,
) {
  const me = "userId" in reader ? reader.userId : reader.privateTo;
  const members = (await records.members.list()).map(({ userId, user }) => ({
    userId,
    name: user.name,
  }));
  const people = new Map(members.map((it) => [it.userId, it]));
  for (const { owner } of deals) {
    if (owner && !people.has(owner.userId)) {
      people.set(owner.userId, owner);
    }
  }
  return { me, owner: filterOfPeople(names, [...people.values()], me) };
}

/** The deal with this ID, or why there is none. */
export async function dealWith(
  { deals }: WorkspaceRecords,
  given: string,
): Promise<DealRow | string> {
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await deals.find(id));
  return row && !row.trashedAt ? row : noCustomerCalled(given, "deal");
}
/**
 * The IDs of now of the contacts that a call names, because one can be merged into another, or why
 * one is not there. Each takes part once. What the call leaves out or clears stays so.
 */
export async function contactsWith(
  records: WorkspaceRecords,
  given: {
    contacts?: Array<string> | undefined;
    sentBy?: string | null | undefined;
    mainContact?: string | null | undefined;
  },
) {
  const { contacts = [], sentBy, mainContact } = given;
  const contactNow = async (id: string | null | undefined) =>
    typeof id === "string" ? customerWith(records, "contact", id) : id;
  const contactIds = new Set<string>();
  for (const id of contacts) {
    const contact = await customerWith(records, "contact", id);
    if (typeof contact === "string") {
      return contact;
    }
    contactIds.add(contact.id);
  }
  const sender = await contactNow(sentBy);
  if (typeof sender === "string") {
    return sender;
  }
  const main = await contactNow(mainContact);
  if (typeof main === "string") {
    return main;
  }
  return {
    contactIds: [...contactIds],
    sentById: sender === null ? null : sender?.id,
    mainContactId: main === null ? null : main?.id,
  };
}
