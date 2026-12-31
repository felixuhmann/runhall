import type {
  Page,
  PageRevision,
  PageRevisionSummary,
  PageTextInput,
  SavePageInput,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { authorOf, byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { nextRevision } from "./pages.rules.ts";
import type { PageRow, Target } from "./pages.service.ts";
import { livePage, toPage, describePage } from "./pages.service.ts";

/** Needs the lock on the page, and the row as it is under it. */
export async function saveText(
  { pages }: Pick<WorkspaceRecords, "pages">,
  author: Signer,
  row: PageRow,
  text: PageTextInput,
) {
  const { next, replaces } = nextRevision(row, author, new Date());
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
