import { ChangeDialog } from "@/features/issues/components/change-dialog";
import { NewIssueDialog } from "@/features/issues/components/new-issue-dialog";
import { TrashIssues } from "@/features/issues/components/trash-issues";
import type { Asked, useIssueItems } from "@/features/issues/hooks/use-issue-items";
import type { ShownIssues } from "@/features/issues/hooks/use-issue-list";
import { startIn } from "@/features/issues/model/start";
import { SaveViewDialog } from "@/features/views/parts/view-dialogs";
import { useShell } from "@/hooks/use-shell";

/** The dialog over a list of issues for what someone began there. */
export function IssueDialogs({
  asked,
  list,
  edits: { change, label, settle },
  onClose,
}: {
  asked: Asked;
  list: ShownIssues;
  edits: Pick<ReturnType<typeof useIssueItems>, "change" | "label" | "settle">;
  onClose: () => void;
}) {
  const { me } = useShell();
  const { address, query, members, labels, projects, looker, names, pathOf } = list;
  switch (asked.kind) {
    case "add":
      // Without the list it would take the project and the labels for gone, and not know the view.
      return query.data ? (
        <NewIssueDialog
          start={{
            ...startIn(address, { me: me.user.id, today: looker.today }, asked.within),
            ...(asked.dealId && { dealId: asked.dealId }),
          }}
          isFollowUp={address.fromSales}
          labels={labels}
          projects={projects}
          pathOf={pathOf}
          onClose={onClose}
        />
      ) : null;
    case "save view":
      return <SaveViewDialog kept={asked.kept} onClose={onClose} />;
    case "change":
      return (
        <ChangeDialog
          what={asked.what}
          issues={asked.issues}
          current={asked.issues.map(
            (seen) => query.data?.issues.find(({ id }) => id === seen.id) ?? seen,
          )}
          members={members}
          labels={labels}
          projects={projects}
          places={looker}
          names={names}
          onClose={onClose}
          onEdit={(edits) =>
            void (asked.what === "label" ? label(edits) : change(asked.issues, edits))
          }
        />
      );
    case "trash":
      return (
        <TrashIssues
          issues={asked.issues}
          onTrashed={(refused) => {
            settle(asked.issues, refused);
          }}
          onClose={onClose}
        />
      );
  }
}
