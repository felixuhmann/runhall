import { endpoints } from "@company/shared";
import type { Desktop } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Circle, FilePen, X } from "lucide-react";
import type { Ref } from "react";
import { Link, useNavigate } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { draftPath } from "@/features/agents/model/agents";
import { desktopQuery, recordingsQuery } from "@/features/computers/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { formatClock, formatInstant } from "@/lib/format/time";

type Awake = Extract<Desktop, { state: "awake" }>;

const actionsDone = (count: number) => `${count} ${count === 1 ? "action" : "actions"}`;

/**
 * Records a task that someone shows on this computer. Done opens the draft that comes from it. A
 * recording that ended stays here for its person, whoever has control by then.
 */
export function Teach({
  agentId,
  conversationId,
  recording,
  canStart,
  done,
}: {
  agentId: string;
  conversationId: string;
  recording: Awake["recording"];
  canStart: boolean;
  done: Ref<HTMLButtonElement>;
}) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const place = { workspaceId, conversationId };
  const { queryKey } = desktopQuery(workspaceId, conversationId);
  const show = async (desktop: Desktop) => {
    await client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, desktop);
  };
  /** The recording can be over, or gone, for another reason than the person thinks. */
  const reload = () => client.invalidateQueries({ queryKey });
  const start = useMutation({
    mutationFn: () =>
      call(endpoints.startRecording, { ...place, recordingId: crypto.randomUUID() }, null),
    onSuccess: show,
    onError: reload,
  });
  const cancel = useMutation({
    mutationFn: (recordingId: string) =>
      call(endpoints.cancelRecording, { ...place, recordingId }, null),
    onSuccess: show,
    onError: reload,
  });
  const finish = useMutation({
    mutationFn: (recordingId: string) =>
      call(endpoints.finishRecording, { ...place, recordingId }, null),
    onSuccess: async (saved) => {
      void client.invalidateQueries(recordingsQuery(workspaceId, conversationId));
      await navigate(draftPath(workspaceId, agentId, conversationId, saved.id));
    },
    onError: reload,
  });
  const isEnding = cancel.isPending || finish.isPending;
  const forget = () => {
    for (const change of [start, cancel, finish]) {
      change.reset();
    }
  };
  const error = start.error ?? cancel.error ?? finish.error;
  return (
    <>
      {recording ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="mr-auto" role="timer">
            {recording.isOver ? "Recording ended. Choose Done within five minutes. " : "Recording "}
            {formatClock(recording.milliseconds)}, {actionsDone(recording.actions)}
          </p>
          <div className="flex gap-3">
            <PendingButton
              icon={X}
              variant="outline"
              pending={cancel.isPending}
              disabled={isEnding}
              onClick={() => {
                forget();
                cancel.mutate(recording.id);
              }}
            >
              Cancel
            </PendingButton>
            <PendingButton
              ref={done}
              icon={Check}
              pending={finish.isPending}
              disabled={isEnding}
              onClick={() => {
                forget();
                finish.mutate(recording.id);
              }}
            >
              Done
            </PendingButton>
          </div>
        </div>
      ) : canStart ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-80 text-muted-foreground">
            Show a task once in the browser and get a draft skill from it. Done sends the pages you
            open, what you click and type, and text from the last page to the model of this thread.
            Runhall leaves out passwords, codes and cards but can miss a field, so sign in first and
            show no secrets.
          </p>
          <PendingButton
            icon={Circle}
            variant="outline"
            pending={start.isPending}
            // Cancel gives the computer back, and would take it from the next recording.
            disabled={cancel.isPending}
            onClick={() => {
              forget();
              start.mutate();
            }}
          >
            Teach a task
          </PendingButton>
        </div>
      ) : null}
      {error ? <ErrorText>{explain(error)}</ErrorText> : null}
    </>
  );
}

/** The way back to drafts that the caller has neither saved nor discarded. */
export function OpenDrafts({
  agentId,
  conversationId,
}: {
  agentId: string;
  conversationId: string;
}) {
  const { workspace } = useShell();
  const { data = [] } = useQuery(recordingsQuery(workspace.id, conversationId));
  return data.length > 0 ? (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" variant="outline" />}>
        <FilePen aria-hidden data-icon="inline-start" />
        Drafts ({data.length})
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-56">
        {data.map(({ id, at }) => (
          <DropdownMenuItem
            key={id}
            render={<Link to={draftPath(workspace.id, agentId, conversationId, id)} />}
          >
            Draft skill from {formatInstant(at)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;
}
