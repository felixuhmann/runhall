import { endpoints } from "@company/shared";
import type { Agent, Member } from "@company/shared";
import { Share2 } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Checklist, toggled } from "@/components/common/checklist";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PeopleGroup } from "@/features/people/parts/people-group";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

interface Props {
  agent: Agent;
  /** Everyone who could still get it. */
  members: Array<Member>;
  onShared: (names: Array<string>) => void;
}

export function ShareDialog({
  isOpen,
  onOpenChange,
  ...props
}: Props & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">Share {props.agent.name}</DialogTitle>
          <DialogDescription>
            It reads only the pages that each of them can read. Nobody sees the threads of someone
            else.
          </DialogDescription>
        </DialogHeader>
        <ShareForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function ShareForm({ agent, members, onShared }: Props) {
  const { workspace } = useShell();
  const [chosen, setChosen] = useState<Array<string>>([]);
  const share = useChange(workspace.id, () =>
    call(
      endpoints.shareAgent,
      { workspaceId: workspace.id, agentId: agent.id },
      { userIds: chosen },
    ),
  );
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        share.mutate(undefined, {
          onSuccess: () => {
            onShared(
              members.filter(({ userId }) => chosen.includes(userId)).map(({ name }) => name),
            );
          },
        });
      }}
    >
      <Checklist label="Teammates" placeholder="Find people…">
        <PeopleGroup
          members={members}
          chosen={chosen}
          onToggle={(userId) => {
            setChosen(toggled(chosen, userId));
          }}
        />
      </Checklist>
      {share.error ? <ErrorText>{explain(share.error)}</ErrorText> : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton
          icon={Share2}
          type="submit"
          pending={share.isPending}
          disabled={chosen.length === 0}
        >
          Share
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
