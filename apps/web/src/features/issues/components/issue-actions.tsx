import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { Link2, MoreHorizontal, Plus, Repeat, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { IconButton } from "@/components/common/icon-button";
import { Neighbours } from "@/components/common/neighbours";
import { localTimeZone } from "@/components/common/time-zone";
import { TrashConfirm } from "@/components/common/trash-confirm";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTrashIssue } from "@/features/issues/api/mutations";
import { ChangeDialog } from "@/features/issues/components/change-dialog";
import { copyLink } from "@/features/issues/components/copy-link";
import { NewIssueDialog } from "@/features/issues/components/new-issue-dialog";
import type { ShownIssues } from "@/features/issues/hooks/use-issue-list";
import { issuePath, issuesPath } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { placesOf } from "@/features/issues/model/arrangement";
import { assignTo, changeKeys } from "@/features/issues/model/changes";
import type { Changed } from "@/features/issues/model/changes";
import { placeIn } from "@/features/issues/model/move";
import { repeatOf } from "@/features/issues/model/repeat";
import { startIn } from "@/features/issues/model/start";
import { useEdits } from "@/features/issues/parts/use-edits";
import { firstOf } from "@/features/routines/model/starts";
import { NewRoutine } from "@/features/routines/parts/form/new-routine";
import { useGoOn } from "@/hooks/use-go-on";
import { useKeys } from "@/hooks/use-keys";
import { useShell } from "@/hooks/use-shell";

/** What stands in the bar of an open issue, with its keys. `address` is the list it was found in. */
export function IssueActions({
  issue,
  list,
  address,
  save,
}: {
  issue: Issue;
  list: ShownIssues;
  address: IssueAddress;
  /** Saves the text at once and tells whether that worked. Absent while nobody can write. */
  save: (() => Promise<boolean>) | undefined;
}) {
  const { me, workspace } = useShell();
  const { number } = issue;
  const [isTrashing, setIsTrashing] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [isRepeating, setIsRepeating] = useState(false);
  const [asking, setAsking] = useState<{ what: Changed; issues: Array<Issue> } | null>(null);
  const { edit } = useEdits();
  // What someone just wrote goes to Trash with the issue, so that restoring it brings that back.
  const askToTrash = async () => {
    if (!save || (await save())) {
      setIsTrashing(true);
    } else {
      const key = issueKey(workspace.issuePrefix, number);
      toast.error(`${key} stays here, because its text is not saved.`);
    }
  };
  const add = () => {
    setIsAdding(true);
  };
  useKeys({
    c: add,
    ...changeKeys((what) => {
      setAsking({ what, issues: [issue] });
    }),
    i: () => void edit(assignTo([issue], me.user.id)),
  });
  return (
    <>
      <IssueNeighbours number={number} list={list} address={address} />
      <IconButton label="Copy link" onClick={() => void copyLink(workspace.id, number)}>
        <Link2 aria-hidden />
      </IconButton>
      <IssueMenu
        onAdd={add}
        onRepeat={() => {
          setIsRepeating(true);
        }}
        onTrash={() => void askToTrash()}
      />
      <TrashIssue
        number={number}
        address={address}
        isOpen={isTrashing}
        onOpenChange={setIsTrashing}
      />
      {/* What a saved view asks for comes with the list. */}
      {isAdding && (list.isThere || list.query.data) ? (
        <NewIssueDialog
          start={startIn(address, { me: me.user.id, today: list.looker.today })}
          isFollowUp={address.fromSales}
          labels={issue.labels}
          projects={issue.projects}
          pathOf={list.pathOf}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
      {isRepeating ? (
        <NewRoutine
          start={{
            ...repeatOf(issue),
            when: [firstOf("week", { day: "", timeZone: localTimeZone })],
          }}
          onClose={() => {
            setIsRepeating(false);
          }}
        />
      ) : null}
      {asking ? (
        <ChangeDialog
          {...asking}
          current={[issue]}
          members={list.members}
          labels={issue.labels}
          projects={issue.projects}
          places={placesOf(issue)}
          names={list.names}
          onClose={() => {
            setAsking(null);
          }}
          onEdit={(edits) => void edit(edits)}
        />
      ) : null}
    </>
  );
}

const IssueMenu = ({
  onAdd,
  onRepeat,
  onTrash,
}: Record<"onAdd" | "onRepeat" | "onTrash", () => void>) => (
  <DropdownMenu>
    <DropdownMenuTrigger render={<IconButton label="More actions" />}>
      <MoreHorizontal aria-hidden />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-56">
      <DropdownMenuItem onClick={onAdd}>
        <Plus />
        New issue
        <DropdownMenuShortcut aria-hidden>C</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onRepeat}>
        <Repeat />
        Repeat…
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onClick={onTrash}>
        <Trash2 />
        Move to Trash
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

function IssueNeighbours({
  number,
  list: { groups },
  address,
}: {
  number: number;
  list: ShownIssues;
  address: IssueAddress;
}) {
  const { workspace } = useShell();
  const place = groups ? placeIn(groups, number) : null;
  const pathOf = (to: number | undefined) =>
    to === undefined ? undefined : issuePath(workspace.id, to, address);
  return place ? (
    <Neighbours
      what="issue"
      position={place.position}
      count={place.count}
      previous={pathOf(place.previous)}
      next={pathOf(place.next)}
    />
  ) : null;
}

function TrashIssue({
  number,
  address,
  isOpen,
  onOpenChange,
}: {
  number: number;
  address: IssueAddress;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const { workspace } = useShell();
  const goOn = useGoOn();
  const key = issueKey(workspace.issuePrefix, number);
  return (
    <TrashConfirm
      name={key}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      body="It leaves every list right away. You can restore it for 30 days."
      mutation={useTrashIssue(workspace.id, number)}
      onDone={() => {
        goOn(issuesPath(workspace.id, address), { replace: true });
      }}
    />
  );
}
