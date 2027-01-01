import { isPlanPause } from "@company/shared";
import type { Conversation, Task } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Cpu, Play, RotateCcw, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { useSteerTask } from "@/features/chat/api/mutations";
import { conversationQuery } from "@/features/chat/api/queries";
import { SendFailed } from "@/features/chat/components/send-failed";
import { labelOfTask } from "@/features/chat/model/task-text";
import type { Open } from "@/features/chat/parts/thread-context";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { blockedIn, codeOf, providerOf } from "@/lib/api/refusal";

function TimeTaken({ since, endedAt }: Task) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (endedAt) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [endedAt]);
  const seconds = Math.max(
    0,
    Math.floor(((endedAt ? Date.parse(endedAt) : now) - Date.parse(since)) / 1000),
  );
  return (
    <span className="tabular-nums">
      {seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`}
    </span>
  );
}

export function TaskRow({ caller, task, open }: { caller: Conversation; task: Task; open: Open }) {
  const client = useQueryClient();
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const { conversationId, title, agent, state, reason } = task;
  const change = useSteerTask(workspaceId, caller.id, task.id);
  // After a refused Continue it is the thread that was refused, not the one this row names.
  const blocked = blockedIn(change.error);
  // Continue can work again next month, so this offers another model beside it.
  const usedUp = typeof reason === "object" && reason?.kind === "budget_used_up" ? reason : null;
  const canPick = usedUp !== null || blocked !== undefined;
  const needsModel = reason === "model_removed";
  // The thread itself says what another try may cost, and how to go on without the device.
  const isPlan = reason !== "deleted" && isPlanPause(reason);
  const goesOnThere = needsModel || isPlan;
  const [Icon, again] =
    isPlan && reason.because === "extra_usage" ? [RotateCcw, "Try again"] : [Play, "Continue"];
  const pick = useMutation({
    mutationFn: async () => {
      // Every row above the paused thread repeats its reason and its agent.
      const leadsThere = (row: Task) =>
        row.state === "waiting" &&
        (blocked !== undefined ||
          (row.waitingOn?.id === task.waitingOn?.id &&
            JSON.stringify(row.reason) === JSON.stringify(reason)));
      const openBelow = async (rows: Array<Task>, from: string): Promise<boolean> => {
        for (const row of rows.filter(leadsThere)) {
          if (row.conversationId) {
            const child: Conversation = await client.query(
              conversationQuery(workspaceId, row.conversationId),
            );
            if (blocked ? child.id === blocked.conversationId : child.run.status === "paused") {
              open(row, from);
              return true;
            }
            if (await openBelow(child.tasks, child.agent.name)) {
              return true;
            }
          }
        }
        return false;
      };
      return openBelow([task], caller.agent.name);
    },
    onSuccess: (isOpen) => {
      if (isOpen) {
        change.reset();
      }
    },
  });
  const steer = (action: "stop" | "continue") => {
    pick.reset();
    change.mutate(action);
  };
  const needsHelp =
    (goesOnThere || canPick) &&
    (!conversationId || pick.data === false || codeOf(pick.error) === "not_found");
  return (
    <li className="flex flex-wrap items-center gap-1 p-2">
      <button
        type="button"
        className="flex min-w-[60%] flex-1 items-center gap-3 rounded-lg p-2 text-left hover:bg-muted focus-visible:ring-2 disabled:pointer-events-none"
        disabled={!conversationId}
        onClick={() => open(task, caller.agent.name)}
      >
        <AgentFace face={agent.face} />
        <span className="min-w-0 flex-1 text-sm wrap-anywhere">
          <span className="font-medium">{agent.name}</span> · {title}
          <span className="block text-xs text-muted-foreground">
            {labelOfTask(task)} · <TimeTaken {...task} />
            {conversationId || reason === "deleted" ? null : " · You cannot open it"}
          </span>
        </span>
        {conversationId ? (
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        ) : null}
      </button>
      <span className="ml-auto flex flex-wrap justify-end gap-1">
        {state === "waiting" &&
        reason !== "deleted" &&
        reason !== "request" &&
        !(goesOnThere && needsHelp) ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={`${again} ${title}`}
            disabled={change.isPending || pick.isPending}
            onClick={goesOnThere ? () => pick.mutate() : () => steer("continue")}
          >
            <Icon aria-hidden data-icon="inline-start" />
            {again}
          </Button>
        ) : null}
        {canPick && !needsHelp ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Pick another model for ${title}`}
            disabled={change.isPending || pick.isPending}
            onClick={() => pick.mutate()}
          >
            <Cpu aria-hidden data-icon="inline-start" />
            Pick another model
          </Button>
        ) : null}
        {state === "working" || state === "waiting" ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Stop ${title}`}
            disabled={change.isPending}
            onClick={() => steer("stop")}
          >
            <Square aria-hidden data-icon="inline-start" className="fill-current" />
            Stop
          </Button>
        ) : null}
      </span>
      {usedUp && usedUp.provider === providerOf(change.error) ? (
        <ErrorText>Still paused. Try again next month or with another model.</ErrorText>
      ) : change.error ? (
        <SendFailed error={change.error} />
      ) : null}
      {needsHelp ? (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          Ask someone who can open the thread with{" "}
          {blocked?.agent ?? task.waitingOn?.name ?? agent.name} to{" "}
          {isPlan ? "continue there" : "pick a model"}.
        </p>
      ) : pick.error ? (
        <SendFailed error={pick.error} />
      ) : null}
    </li>
  );
}
