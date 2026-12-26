import { endpoints } from "@company/shared";
import type { Conversation, Task } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Play, Square } from "lucide-react";
import { createContext, use, useEffect, useState } from "react";
import { ErrorText } from "@/components/feedback";
import { AgentFace } from "@/components/names";
import { Button } from "@/components/ui/button";
import { call } from "@/lib/api";
import { mergeResponse, nameOf } from "@/lib/ask";
import type { Work } from "@/lib/ask";
import { explain, pauseText } from "@/lib/messages";
import { conversationQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export const TaskContext = createContext<{
  conversation: Conversation;
  open: (task: Task) => void;
} | null>(null);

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
        {active ? "Working" : "Worked"} with {count === 1 ? "1 agent" : `${count} agents`}
      </h3>
      <ul className="divide-y rounded-xl border">
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            caller={thread.conversation.id}
            open={() => thread.open(task)}
          />
        ))}
      </ul>
    </section>
  );
}

function labelOf({ state, reason, activity }: Task) {
  if (reason === "deleted") {
    return "Agent deleted";
  }
  if (state === "complete") {
    return "Done";
  }
  if (state === "stopped") {
    return "Stopped";
  }
  if (reason === "subtask") {
    return "Waiting on another task";
  }
  if (reason) {
    return "Paused. " + pauseText[reason];
  }
  if (!activity) {
    return "Working";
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
  if (activity.lookup) {
    return nameOf(activity.lookup);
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

function TaskRow({ caller, task, open }: { caller: string; task: Task; open: () => void }) {
  const client = useQueryClient();
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const { conversationId, title, agent, state, reason } = task;
  const change = useMutation({
    mutationFn: (action: "stop" | "continue") =>
      action === "continue" && conversationId
        ? call(
            endpoints.say,
            { workspaceId, conversationId },
            { id: crypto.randomUUID(), text: null },
          )
        : call(endpoints.stopTask, { workspaceId, conversationId: caller, taskId: task.id }, null),
    onSuccess: (update) => {
      client.setQueryData(conversationQuery(workspaceId, update.id).queryKey, (saved) =>
        mergeResponse(saved, update),
      );
      if (update.id !== caller) {
        void client.invalidateQueries({
          queryKey: conversationQuery(workspaceId, caller).queryKey,
        });
      }
    },
  });
  return (
    <li className="flex flex-wrap items-center gap-1 p-2">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-left hover:bg-muted focus-visible:ring-2 disabled:pointer-events-none"
        disabled={!conversationId}
        onClick={open}
      >
        <AgentFace face={agent.face} />
        <span className="min-w-0 flex-1 text-sm wrap-anywhere">
          <span className="font-medium">{agent.name}</span> · {title}
          <span className="block text-xs text-muted-foreground">
            {labelOf(task)} · <TimeTaken {...task} />
          </span>
        </span>
        {conversationId ? (
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        ) : null}
      </button>
      {conversationId && state === "waiting" ? (
        <Button
          size="icon-sm"
          variant="outline"
          aria-label={`Continue ${title}`}
          disabled={change.isPending}
          onClick={
            reason === "subtask" || reason === "model_removed"
              ? open
              : () => change.mutate("continue")
          }
        >
          <Play aria-hidden />
        </Button>
      ) : null}
      {state === "working" || state === "waiting" ? (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Stop ${title}`}
          disabled={change.isPending}
          onClick={() => change.mutate("stop")}
        >
          <Square aria-hidden className="size-3 fill-current" />
        </Button>
      ) : null}
      {change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
    </li>
  );
}
