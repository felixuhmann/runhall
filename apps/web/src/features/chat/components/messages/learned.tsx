import { useQuery } from "@tanstack/react-query";
import { Blocks, FileDiff, GraduationCap, Undo2 } from "lucide-react";
import { use, useState } from "react";
import { Link } from "react-router";
import { LinkButton, PendingButton } from "@/components/common/buttons";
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
import { agentsQuery } from "@/features/agents/api/queries";
import { agentSettingsPath } from "@/features/agents/model/address";
import { useUndoLesson } from "@/features/chat/api/mutations";
import {
  ChangedSettings,
  ChangedSkill,
  NewSkill,
} from "@/features/chat/components/messages/learned-changes";
import { nameFor } from "@/features/chat/model/messages";
import type { Authors } from "@/features/chat/model/messages";
import type { Learned } from "@/features/chat/model/turns";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { skillPath } from "@/features/skills/model/address";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** One thing the agent learned or changed about itself, with why. Anyone here can look at it. */
export function LearnedLine({
  lesson,
  authors,
}: {
  lesson: Learned;
  authors: Authors | undefined;
}) {
  const { workspace } = useShell();
  const conversation = use(TaskContext)?.conversation;
  const agentId = conversation?.agent.id ?? "";
  const { data: agents = [] } = useQuery(agentsQuery(workspace.id));
  const [isLooking, setIsLooking] = useState(false);
  const undo = useUndoLesson(workspace.id, conversation?.id ?? "", lesson.position);
  const { name, reason, change, undoneBy } = lesson;
  const isSkill = change.of === "skill";
  const mayUndo = isSkill || agents.some(({ id, canEdit }) => id === agentId && canEdit);
  const versions = isSkill
    ? `${skillPath(workspace.id, change.skillId)}/versions`
    : `${agentSettingsPath(workspace.id, agentId)}/versions`;
  const title = isSkill ? `Learned: ${name}` : "Changed its own settings";
  return (
    <section aria-label={title} className="flex max-w-full flex-col gap-2">
      <div className="flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2 text-sm">
        <GraduationCap aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
          <p className="font-medium">{title}</p>
          <p className="text-muted-foreground">{reason}</p>
          {undoneBy ? (
            <p className="text-muted-foreground">{nameFor(undoneBy, authors)} undid this.</p>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setIsLooking(true);
            }}
          >
            <FileDiff aria-hidden data-icon="inline-start" />
            View
          </Button>
          {undoneBy || !mayUndo ? null : (
            <PendingButton
              icon={Undo2}
              size="sm"
              variant="outline"
              pending={undo.isPending}
              onClick={() => {
                undo.mutate();
              }}
            >
              Undo
            </PendingButton>
          )}
        </div>
      </div>
      {undo.error ? (
        <ErrorText>
          {codeOf(undo.error) === "changed_elsewhere" ? (
            <>
              Undo would overwrite later changes. Open <Link to={versions}>Versions</Link> to
              compare.
            </>
          ) : (
            explain(undo.error)
          )}
        </ErrorText>
      ) : null}
      <Dialog open={isLooking} onOpenChange={setIsLooking}>
        <DialogContent className="max-h-svh grid-cols-1 overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="mr-6 wrap-anywhere">{title}</DialogTitle>
            <DialogDescription className="wrap-anywhere">{reason}</DialogDescription>
          </DialogHeader>
          {isSkill ? (
            change.from === null ? (
              <NewSkill change={change} />
            ) : (
              <ChangedSkill change={change} from={change.from} name={name} />
            )
          ) : (
            <ChangedSettings agentId={agentId} change={change} name={name} />
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
            {isSkill ? (
              <LinkButton icon={Blocks} to={skillPath(workspace.id, change.skillId)}>
                Open skill
              </LinkButton>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
