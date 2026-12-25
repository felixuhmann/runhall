import { endpoints, TRASH_DAYS } from "@company/shared";
import type { TrashedPage } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorText, Loaded, Notice } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Button } from "@/components/ui/button";
import { call } from "@/lib/api";
import { explain } from "@/lib/messages";
import { trashQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function Trash() {
  const { workspace } = useShell();
  const [notice, setNotice] = useState("");
  return (
    <Loaded query={useQuery(trashQuery(workspace.id))}>
      {(pages) => (
        <>
          <Heading title="Trash" workspace={workspace.name} />
          <p className="mt-3 text-muted">
            Pages are deleted for good {TRASH_DAYS} days after they were moved here.
          </p>
          {notice ? <Notice>{notice}</Notice> : null}
          {pages.length > 0 ? (
            <ul className="mt-10 border-t border-border">
              {pages.map((page) => (
                <TrashRow key={page.id} page={page} onDone={setNotice} />
              ))}
            </ul>
          ) : (
            <p className="mt-10 border-t border-border pt-10 text-muted">Trash is empty.</p>
          )}
        </>
      )}
    </Loaded>
  );
}

function TrashRow({ page, onDone }: { page: TrashedPage; onDone: (notice: string) => void }) {
  const { workspace } = useShell();
  const { id: pageId, title, daysLeft } = page;
  const restore = useChange(workspace.id, () =>
    call(endpoints.restorePage, { workspaceId: workspace.id, pageId }, null),
  );
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-b border-border py-5">
      <div className="min-w-0">
        <p className="text-heading wrap-anywhere">{title}</p>
        <p className="text-sm text-muted">{daysLeft === 1 ? "1 day" : `${daysLeft} days`} left</p>
      </div>
      <Button
        variant="outline"
        aria-label={`Restore ${title}`}
        pending={restore.isPending}
        onClick={() => {
          restore.mutate(undefined, {
            onSuccess: () => {
              onDone(`${title} is back in the page list.`);
            },
          });
        }}
      >
        Restore
      </Button>
      {restore.error ? <ErrorText>{explain(restore.error)}</ErrorText> : null}
    </li>
  );
}
