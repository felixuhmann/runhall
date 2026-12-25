import { randomUUID } from "node:crypto";
import { SEARCH_LIMIT } from "@company/shared";
import type {
  CreatePageInput,
  Page,
  PageAccessInput,
  PageListItem,
  PageMatch,
  PageRevision,
  PageRevisionSummary,
  SavePageInput,
  SetPageAccessInput,
  TrashedPage,
} from "@company/shared";
import { canManageAccess } from "../domain/access.ts";
import { daysLeft, isSameSitting, snippetSegments } from "../domain/page.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  pageId: string;
}

type Reader = Pick<Actor, "id">;
type PageRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["pages"]["find"]>>>;

const isManager = (row: PageRow, { workspace, role }: Entry, actor: Reader) =>
  canManageAccess(row, workspace, { userId: actor.id, role });

const toPage = (row: PageRow, entry: Entry, actor: Reader): Page => ({
  id: row.id,
  parentId: row.parentId,
  title: row.title,
  body: row.body,
  revision: row.revision,
  lastEdit: { by: row.savedBy, at: row.savedAt.toISOString() },
  access: row.readers ? { kind: "selected", readers: row.readers } : { kind: "everyone" },
  canManageAccess: isManager(row, entry, actor),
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

/** Null means everyone. Whoever chooses the readers stays one of them. */
const wantedReaders = (access: PageAccessInput, actor: Actor) =>
  access.kind === "selected" ? [...new Set([actor.id, ...access.readerIds])] : null;

const sameReaders = (row: PageRow, readerIds: Array<string> | null) =>
  row.readers?.length === readerIds?.length &&
  (row.readers ?? []).every(({ userId }) => readerIds?.includes(userId));

/** Needs either workspace lock, so that nobody chosen here can leave in between. */
async function restrict({ records, workspace }: Entry, pageId: string, readerIds: Array<string>) {
  if (workspace.kind !== "team") {
    throw new Problem("forbidden");
  }
  const members = new Set((await records.members()).map(({ userId }) => userId));
  if (!readerIds.every((userId) => members.has(userId))) {
    throw new Problem("invalid");
  }
  await records.pages.setReaders(pageId, readerIds);
}

export function listPages(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<PageListItem>> {
  return enter(database, { userId: actor.id, workspaceId }, ({ records }) => records.pages.live());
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

export function createPage(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { key, access, ...input }: CreatePageInput,
): Promise<Page> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { pages } = entry.records;
    const readerIds = wantedReaders(access, actor);
    if (!(await pages.createdWith(actor.id, key))) {
      if (input.parentId) {
        await livePage(entry, input.parentId);
      }
      const id = randomUUID();
      if (await pages.create(actor.id, { id, creationKey: key, ...input })) {
        if (readerIds) {
          await restrict(entry, id, readerIds);
        }
        return describePage(entry, actor, id);
      }
    }
    const pageId = await pages.createdWith(actor.id, key);
    if (!pageId) {
      throw new Problem("not_found");
    }
    const row = await livePage(entry, pageId);
    const first = await pages.revision(pageId, 1);
    if (
      row.storedParentId !== input.parentId ||
      first?.title !== input.title ||
      first.body !== input.body ||
      !sameReaders(row, readerIds)
    ) {
      throw new Problem("already_created");
    }
    return toPage(row, entry, actor);
  });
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
    const next = { pageId, number: row.revision + 1, title, body };
    if (isSameSitting(row, actor.id)) {
      await pages.addRevision(actor.id, { ...next, startedAt: row.startedAt });
      await pages.deleteRevision(pageId, row.revision);
    } else {
      await pages.addRevision(actor.id, next);
    }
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
    const readerIds = wantedReaders(access, actor);
    if (sameReaders(row, readerIds)) {
      return toPage(row, entry, actor);
    }
    if (!sameReaders(row, base.kind === "selected" ? base.readerIds : null)) {
      throw new Problem("changed_elsewhere");
    }
    await (readerIds ? restrict(entry, pageId, readerIds) : records.pages.setReaders(pageId, null));
    await records.record(actor.id, { kind: "page.access_changed", detail: { pageId, readerIds } });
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

const toRevision = (row: RevisionRow): PageRevisionSummary => ({
  number: row.number,
  title: row.title,
  by: row.author.name,
  at: row.createdAt.toISOString(),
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
  actor: Reader,
  workspaceId: string,
  query: string,
): Promise<Array<PageMatch>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.pages.search(query, SEARCH_LIMIT)).map(({ snippet, ...page }) => ({
      ...page,
      snippet: snippetSegments(snippet),
    })),
  );
}
