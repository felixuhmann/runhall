import type { Page, SetPageAccessInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { areSameReaders } from "./pages.rules.ts";
import type { Selected } from "./pages.rules.ts";
import type { PageRow, Target } from "./pages.service.ts";
import { livePage, isManager, wanted, toPage, restrict, describePage } from "./pages.service.ts";

export const readersOf = ({ selected }: PageRow): Selected | null =>
  selected && {
    readerIds: selected.readers.map(({ userId }) => userId),
    roleIds: selected.roles.map(({ id }) => id),
  };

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
    await records.workspaces.record(actor.id, {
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
