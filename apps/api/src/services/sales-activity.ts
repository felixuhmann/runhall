import { mentionedIn, todayIn } from "@company/shared";
import type {
  ActivityTarget,
  ChangeActivityInput,
  FollowSalesInput,
  LogActivityInput,
  LoggedActivity,
  ReadSalesInput,
} from "@company/shared";
import { byPerson } from "../repositories/actor-records.ts";
import type { Signer } from "../repositories/actor-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { checkPeople } from "./comments.ts";
import { alone } from "./customers.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Place {
  workspaceId: string;
  activityId: string;
}

/** One in Trash gives the same answer as one that is missing. */
async function checkTarget(records: WorkspaceRecords, { kind, id }: ActivityTarget) {
  const row = await (kind === "company" ? records.companies : records.deals).find(id);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
}

/** A day to come is refused, because a last contact lies behind. Those in `known` can be in Trash. */
async function checkLogged(
  { workspace, contacts }: WorkspaceRecords,
  { day, contactIds }: { day: string; contactIds: Array<string> },
  known: Array<string> = [],
) {
  if (day > todayIn((await workspace())?.timeZone ?? "UTC", new Date())) {
    throw new Problem("invalid");
  }
  for (const id of contactIds.filter((it) => !known.includes(it))) {
    const contact = await contacts.find(id);
    if (!contact || contact.trashedAt) {
      throw new Problem("invalid");
    }
  }
}

/** Only comments have replies, one level deep, about the same company or deal. */
async function checkParent(
  { salesActivity }: WorkspaceRecords,
  about: ActivityTarget,
  parentId: string,
) {
  const parent = await salesActivity.find(parentId);
  if (!parent || parent.body === null || parent.about.id !== about.id) {
    throw new Problem("not_found");
  }
  if (parent.kind !== "comment" || parent.parentId !== null) {
    throw new Problem("invalid");
  }
}

/**
 * Adds what someone wrote, whom its author and whoever it names follow from then on. A repeated
 * request, and an email whose Message-ID is there already, give the first entry and write nothing.
 * The former comes before every check, because what it names can have gone since. Needs the workspace
 * alone.
 */
export async function addActivity(
  records: WorkspaceRecords,
  by: Signer,
  input: LogActivityInput,
): Promise<LoggedActivity> {
  const { salesActivity } = records;
  const { id, kind, about, body } = input;
  const known = await salesActivity.find(id);
  if (known?.authorId === by.id) {
    return { id, about: known.about };
  }
  if (known) {
    throw new Problem("already_created");
  }
  await checkTarget(records, about);
  const messageId = kind === "email" ? input.messageId : null;
  const first = messageId === null ? null : await salesActivity.withMessageId(messageId);
  if (first) {
    return { id: first.id, about: first.about };
  }
  const parentId = kind === "comment" ? input.parentId : null;
  if (parentId !== null) {
    await checkParent(records, about, parentId);
  }
  if (kind !== "comment") {
    await checkLogged(records, input);
  }
  const named = mentionedIn(body).map((it) => it.id);
  // An agent is no member, so nobody can ask one here.
  await checkPeople(records, named);
  const position = await salesActivity.nextNews(about);
  const isAdded = await salesActivity.add({
    id,
    about,
    kind,
    parentId,
    authorId: by.id,
    runId: by.runId,
    body,
    named,
    day: kind === "comment" ? null : input.day,
    contactIds: kind === "comment" ? [] : input.contactIds,
    messageId,
    position,
  });
  if (!isAdded) {
    throw new Problem("already_created");
  }
  await salesActivity.follow(about, [by.id, ...named], position - 1);
  const written = await salesActivity.find(id);
  if (!written) {
    throw new Problem("not_found");
  }
  return { id, about: written.about };
}
export const logActivity = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: LogActivityInput,
): Promise<LoggedActivity> =>
  enter(database, alone(actor, workspaceId), ({ records }) =>
    addActivity(records, byPerson(actor), input),
  );

async function ownActivity(records: WorkspaceRecords, actor: Actor, id: string) {
  const activity = await records.salesActivity.find(id);
  if (!activity) {
    throw new Problem("not_found");
  }
  if (activity.authorId !== actor.id) {
    throw new Problem("forbidden");
  }
  await checkTarget(records, activity.about);
  return activity;
}

export const changeActivity = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, activityId }: Place,
  input: ChangeActivityInput,
): Promise<null> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    const { salesActivity } = records;
    const { kind, body, day } = await ownActivity(records, actor, activityId);
    if (body === null) {
      throw new Problem("not_found");
    }
    if ((kind === "comment") !== (input.kind === "comment")) {
      throw new Problem("invalid");
    }
    if (input.kind === "logged") {
      const known = await salesActivity.contactsOf(activityId);
      await checkLogged(records, input, known);
      const isSame =
        input.body === body &&
        input.day === day &&
        known.length === input.contactIds.length &&
        known.every((id) => input.contactIds.includes(id));
      if (!isSame) {
        await salesActivity.edit(activityId, { body: input.body, logged: input });
      }
    } else if (input.body !== body) {
      await salesActivity.edit(activityId, { body: input.body });
    }
    return null;
  });

export const deleteActivity = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, activityId }: Place,
): Promise<null> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    if ((await ownActivity(records, actor, activityId)).body !== null) {
      await records.salesActivity.remove(activityId);
    }
    return null;
  });

export const followSales = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { about, following }: FollowSalesInput,
): Promise<null> =>
  enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    await checkTarget(records, about);
    const { news } = await records.salesActivity.followed(about, actor.id);
    await records.salesActivity.setFollowing(about, actor.id, following, news);
    return null;
  });

export const readSalesNews = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { about, through }: ReadSalesInput,
): Promise<null> =>
  enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    await checkTarget(records, about);
    const { news } = await records.salesActivity.followed(about, actor.id);
    await records.salesActivity.read(about, actor.id, Math.min(through, news));
    return null;
  });
