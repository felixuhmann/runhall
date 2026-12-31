import { randomUUID } from "node:crypto";
import { SEARCH_LIMIT, linkedPageIds } from "@company/shared";
import type {
  CreatePageInput,
  MovePageInput,
  Page,
  PageAccessInput,
  PageListItem,
  PageMatch,
  PageRevision,
  PageRevisionSummary,
  PageTextInput,
  ReaderNames,
  SavePageInput,
  SetPageAccessInput,
  TrashedPage,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { authorOf, byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import type { Reader as ThreadReader } from "../../database/database.ts";
import { enter, enterAs } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { Wanted } from "../../database/ranking.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { snippetOf } from "../search/search.rules.ts";
import { canManageAccess } from "../workspaces/workspaces.rules.ts";
import { daysLeft, nextRevision } from "./pages.rules.ts";

interface Target {
  workspaceId: string;
  pageId: string;
}

type Reader = Pick<Actor, "id">;
export type PageRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["pages"]["find"]>>>;

const isManager = (row: PageRow, { workspace, role }: Entry, actor: Reader) =>
  canManageAccess(row, workspace, { userId: actor.id, role });

const toPage = async (row: PageRow, entry: Entry, actor: Reader): Promise<Page> => ({
  id: row.id,
  parentId: row.parentId,
  title: row.title,
  body: row.body,
  revision: row.revision,
  lastEdit: {
    by: { name: row.savedBy, face: row.savedByFace },
    at: row.savedAt.toISOString(),
    thread: row.thread,
  },
  access: row.selected ? { kind: "selected", ...row.selected } : { kind: "everyone" },
  canManageAccess: isManager(row, entry, actor),
  projects: await entry.records.projects.ofPage(row.id),
  companies: await entry.records.companies.ofPage(row.id),
  deals: await entry.records.deals.ofPage(row.id),
});

/** A page in Trash gives the same answer as one that is missing or hidden from this person. */
async function livePage({ records }: Entry, pageId: string): Promise<PageRow> {
  const row = await records.pages.find(pageId);
  if (!row || row.trashedAt) {
    throw new Problem("not_found");
  }
  return row;
}

const describePage = async (entry: Entry, actor: Reader, pageId: string) =>
  toPage(await livePage(entry, pageId), entry, actor);

export interface Selected {
  readerIds: Array<string>;
  roleIds: Array<string>;
}

/** Null means everyone. Whoever chooses the readers stays one of them. */
const wanted = (access: PageAccessInput, actor: Actor): Selected | null =>
  access.kind === "selected"
    ? {
        readerIds: [...new Set([actor.id, ...access.readerIds])],
        roleIds: [...new Set(access.roleIds)],
      }
    : null;

const sameIds = (some: Array<string>, others: Array<string>) =>
  some.length === others.length && some.every((id) => others.includes(id));

export const readersOf = ({ selected }: PageRow): Selected | null =>
  selected && {
    readerIds: selected.readers.map(({ userId }) => userId),
    roleIds: selected.roles.map(({ id }) => id),
  };

export const readerNamesOf = ({ selected }: PageRow): ReaderNames =>
  selected
    ? {
        people: selected.readers.map(({ name }) => name),
        roles: selected.roles.map(({ name }) => name),
      }
    : "everyone";

export const areSameReaders = (some: Selected | null, others: Selected | null) =>
  some && others
    ? sameIds(some.readerIds, others.readerIds) && sameIds(some.roleIds, others.roleIds)
    : some === others;

/** Needs either workspace lock, so that nobody and no role chosen here can go in between. */
async function restrict(records: WorkspaceRecords, pageId: string, access: Selected) {
  const members = new Set((await records.members()).map(({ userId }) => userId));
  const roles = new Set((await records.readRoles.all()).map(({ id }) => id));
  if (
    !access.readerIds.every((userId) => members.has(userId)) ||
    !access.roleIds.every((id) => roles.has(id))
  ) {
    throw new Problem("invalid");
  }
  await records.pages.setReaders(pageId, access);
}

const listed = async ({ records }: Entry): Promise<Array<PageListItem>> =>
  (await records.pages.live()).map(({ position: _position, ...item }) => item);

export function listPages(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<PageListItem>> {
  return enter(database, { userId: actor.id, workspaceId }, listed);
}

export function readPage(
  { database }: Runtime,
  actor: Reader,
  { workspaceId, pageId }: Target,
): Promise<Page> {
  return enter(database, { userId: actor.id, workspaceId }, (entry) =>
    describePage(entry, actor, pageId),
  );
}

/**
 * For a run. With the names of the page above it, of the pages its text links to and of the
 * projects that link to it, as far as whoever reads in the thread can read them.
 */
export function readPageWithRelations(
  { database }: Runtime,
  reader: ThreadReader,
  { workspaceId, pageId }: Target,
) {
  return enterAs(database, workspaceId, reader, async ({ records }) => {
    const row = await records.pages.find(pageId);
    if (!row || row.trashedAt) {
      throw new Problem("not_found");
    }
    const page = {
      id: row.id,
      parentId: row.parentId,
      title: row.title,
      body: row.body,
      lastEdit: { by: row.savedBy, at: row.savedAt.toISOString() },
      readers: readerNamesOf(row),
    };
    const pages = await records.pages.live();
    const named = (ids: Array<string | null>) =>
      ids.flatMap((id) => {
        const found = pages.find((listed) => listed.id === id);
        return found ? { id: found.id, title: found.title } : [];
      });
    const [parent] = named([page.parentId]);
    const related = named(linkedPageIds(page.body).filter((id) => id !== pageId));
    const projects = await records.projects.ofPage(pageId);
    const companies = await records.companies.ofPage(pageId);
    const deals = await records.deals.ofPage(pageId);
    return { ...page, parent, related, projects, companies, deals };
  });
}

export function createPage(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { access, ...input }: CreatePageInput,
): Promise<Page> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    if (input.parentId) {
      await livePage(entry, input.parentId);
    }
    const id = randomUUID();
    await entry.records.pages.create(byPerson(actor), { id, ...input });
    const selected = wanted(access, actor);
    if (selected) {
      await restrict(entry.records, id, selected);
    }
    return describePage(entry, actor, id);
  });
}

/** Takes the lock alone, so that two moves at once cannot put two pages below each other. */
export function movePage(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
  { parentId, afterId }: MovePageInput,
): Promise<Array<PageListItem>> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const { pages } = entry.records;
    const row = await livePage(entry, pageId);
    if (pageId === workspaceId) {
      throw new Problem("forbidden");
    }
    if (parentId) {
      await livePage(entry, parentId);
      if (await pages.isWithin(parentId, pageId)) {
        throw new Problem("page_loop");
      }
    }
    const beside = (await pages.live()).filter(
      (page) => page.parentId === parentId && page.id !== pageId && page.id !== workspaceId,
    );
    const index = beside.findIndex(({ id }) => id === afterId);
    if (afterId && index === -1) {
      throw new Problem("changed_elsewhere");
    }
    await pages.place(pageId, {
      // Below a page this person cannot open, it only changes its order.
      parentId: parentId === row.parentId ? row.storedParentId : parentId,
      after: beside[index]?.position ?? null,
      before: beside[index + 1]?.position ?? null,
    });
    return listed(entry);
  });
}

/** Needs the lock on the page, and the row as it is under it. */
export async function saveText(
  { pages }: Pick<WorkspaceRecords, "pages">,
  author: Signer,
  row: PageRow,
  text: PageTextInput,
) {
  const { next, replaces } = nextRevision(row, author);
  await pages.addRevision(author, { pageId: row.id, ...next, ...text });
  if (replaces !== null) {
    await pages.deleteRevision(row.id, replaces);
  }
}

export function savePage(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
  { title, body, baseRevision }: SavePageInput,
): Promise<Page> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { pages } = entry.records;
    await pages.lock(pageId);
    const row = await livePage(entry, pageId);
    if (row.title === title && row.body === body) {
      return toPage(row, entry, actor);
    }
    if (row.revision !== baseRevision) {
      throw new Problem("changed_elsewhere");
    }
    await saveText(entry.records, byPerson(actor), row, { title, body });
    return describePage(entry, actor, pageId);
  });
}

/** Always begins a new version, so that what the page says now stays in its history. */
export function restoreRevision(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
  number: number,
  baseRevision: number,
): Promise<Page> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { pages } = entry.records;
    await pages.lock(pageId);
    const row = await livePage(entry, pageId);
    const old = await pages.revision(pageId, number);
    if (!old) {
      throw new Problem("not_found");
    }
    const { title, body } = old;
    if (row.title === title && row.body === body) {
      return toPage(row, entry, actor);
    }
    if (row.revision !== baseRevision) {
      throw new Problem("changed_elsewhere");
    }
    await pages.addRevision(byPerson(actor), { pageId, number: row.revision + 1, title, body });
    return describePage(entry, actor, pageId);
  });
}

export function setPageAccess(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
  { access, base }: SetPageAccessInput,
): Promise<Page> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    const { records } = entry;
    const row = await livePage(entry, pageId);
    if (!isManager(row, entry, actor)) {
      throw new Problem("forbidden");
    }
    const selected = wanted(access, actor);
    if (areSameReaders(readersOf(row), selected)) {
      return toPage(row, entry, actor);
    }
    if (!areSameReaders(readersOf(row), base.kind === "selected" ? base : null)) {
      throw new Problem("changed_elsewhere");
    }
    await (selected ? restrict(records, pageId, selected) : records.pages.setReaders(pageId, null));
    await records.record(actor.id, {
      kind: "page.access_changed",
      detail: {
        pageId,
        readerIds: selected?.readerIds ?? null,
        roleIds: selected?.roleIds ?? null,
      },
    });
    return describePage(entry, actor, pageId);
  });
}

/** Doing either twice changes nothing the second time. */
async function setTrashed(
  { records, workspace }: Entry,
  actor: Actor,
  pageId: string,
  isTrashed: boolean,
) {
  const row = await records.pages.find(pageId);
  if (!row) {
    throw new Problem("not_found");
  }
  if (pageId === workspace.id && isTrashed) {
    throw new Problem("forbidden");
  }
  if ((row.trashedAt !== null) !== isTrashed) {
    await records.pages.setTrashedAt(pageId, isTrashed ? new Date() : null);
    await records.record(actor.id, {
      kind: isTrashed ? "page.trashed" : "page.restored",
      detail: { pageId },
    });
  }
}

// Recording an event waits for the workspace lock, so these two take it before they touch the page.

export function trashPage(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    await setTrashed(entry, actor, pageId, true);
    return null;
  });
}

export function restorePage(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
): Promise<Page> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async (entry) => {
    await setTrashed(entry, actor, pageId, false);
    return describePage(entry, actor, pageId);
  });
}

export function listTrash(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<TrashedPage>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.pages.trashed()).map(({ id, title, trashedAt }) => ({
      id,
      title,
      daysLeft: daysLeft(trashedAt),
    })),
  );
}

type RevisionRow = Awaited<ReturnType<WorkspaceRecords["pages"]["revisions"]>>[number];

const threadOf = (thread: { id: string; agentId: string } | undefined) =>
  thread ? { agentId: thread.agentId, conversationId: thread.id } : null;

const toRevision = (row: RevisionRow): PageRevisionSummary => ({
  number: row.number,
  title: row.title,
  by: authorOf(row.author),
  at: row.createdAt.toISOString(),
  thread: threadOf(row.run?.conversation),
});

export function listRevisions(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
): Promise<Array<PageRevisionSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async (entry) => {
    await livePage(entry, pageId);
    return (await entry.records.pages.revisions(pageId)).map(toRevision);
  });
}

export function readRevision(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, pageId }: Target,
  number: number,
): Promise<PageRevision> {
  return enter(database, { userId: actor.id, workspaceId }, async (entry) => {
    await livePage(entry, pageId);
    const row = await entry.records.pages.revision(pageId, number);
    if (!row) {
      throw new Problem("not_found");
    }
    return { ...toRevision(row), body: row.body };
  });
}

export function searchPages(
  { database }: Runtime,
  reader: ThreadReader,
  workspaceId: string,
  wanted: Wanted,
  length: number,
): Promise<Array<PageMatch>> {
  return enterAs(database, workspaceId, reader, async ({ records }) =>
    (await records.pages.search(wanted, SEARCH_LIMIT)).map(({ text, found, ...page }) => ({
      ...page,
      snippet: snippetOf(text, found, length),
    })),
  );
}
