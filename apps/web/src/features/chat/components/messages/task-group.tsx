import { endpoints, isPlanPause } from "@company/shared";
import type { Conversation, Task } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Cpu, Play, RotateCcw, Square } from "lucide-react";
import { use, useEffect, useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { conversationQuery } from "@/features/chat/api/queries";
import { SendFailed } from "@/features/chat/components/send-failed";
import {
  connectedActivity,
  mergeResponse,
  nameOf,
  shortCommand,
} from "@/features/chat/model/conversations";
import type { Work } from "@/features/chat/model/conversations";
import { pauseText } from "@/features/chat/model/pauses";
import { TaskContext } from "@/features/chat/parts/thread-context";
import type { Open } from "@/features/chat/parts/thread-context";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { blockedIn, codeOf, providerOf } from "@/lib/api/refusal";

export function TaskGroup({ work }: { work: Array<Work> }) {
  const thread = use(TaskContext);
  if (!thread) {
    return null;
  }
  const steps = new Set(work.flatMap((it) => ("position" in it ? [it.position] : [])));
  const tasks = thread.conversation.tasks.filter(({ step }) => steps.has(step));
  if (!tasks.length) {
    return null;
  }
  const count = tasks.length;
  const active = tasks.some((task) => task.open);
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">
        {active ? "Working" : "Worked"} on {count === 1 ? "1 task" : `${count} tasks`}
      </h3>
      <ul className="divide-y rounded-xl border">
        {tasks.map((task) => (
          <TaskRow
            key={task.id + task.state + JSON.stringify(task.reason)}
            task={task}
            caller={thread.conversation}
            open={thread.open}
          />
        ))}
      </ul>
    </section>
  );
}

function labelOf({ state, reason, activity, agent, waitingOn }: Task) {
  if (reason === "deleted") {
    return "Agent deleted";
  }
  if (state === "complete") {
    return "Done";
  }
  if (state === "stopped") {
    return "Stopped";
  }
  if (reason === "request") {
    return "Waiting for your decision";
  }
  if (reason) {
    // A task also waits when an agent it handed on to is paused, any number of levels below.
    const who = waitingOn && waitingOn.id !== agent.id ? `${waitingOn.name} is paused` : "Paused";
    return `${who}. ${pauseText(reason)}`;
  }
  if (!activity) {
    return "Working";
  }
  if (activity.waitsFor) {
    return `Waiting for ${activity.waitsFor}`;
  }
  if (activity.status === "queued") {
    return "Waiting to start";
  }
  if (activity.status === "complete") {
    return "Waiting for results";
  }
  if (activity.doing === "retrying") {
    return "Trying again";
  }
  if (activity.doing === "summarizing") {
    return "Summarizing";
  }
  if (activity.doing) {
    return connectedActivity(activity.doing);
  }
  if (activity.lookup) {
    return nameOf(activity.lookup);
  }
  if (activity.command) {
    return `Running ${shortCommand(activity.command)}`;
  }
  return activity.writing ? "Writing" : "Thinking";
}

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

function TaskRow({ caller, task, open }: { caller: Conversation; task: Task; open: Open }) {
  const client = useQueryClient();
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const { conversationId, title, agent, state, reason } = task;
  const change = useMutation({
    onMutate: () => pick.reset(),
    // Both go through the thread that handed the task over, so they work for everyone who can
    // write there, also for those who cannot open the thread of the task.
    mutationFn: (action: "stopTask" | "continueTask") =>
      call(endpoints[action], { workspaceId, conversationId: caller.id, taskId: task.id }, null),
    onSuccess: (update) => {
      client.setQueryData(conversationQuery(workspaceId, caller.id).queryKey, (saved) =>
        mergeResponse(saved, update),
      );
    },
  });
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
            {labelOf(task)} · <TimeTaken {...task} />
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
            onClick={goesOnThere ? () => pick.mutate() : () => change.mutate("continueTask")}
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
            onClick={() => change.mutate("stopTask")}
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
