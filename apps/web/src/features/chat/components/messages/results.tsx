import { MessagePrimitive } from "@assistant-ui/react";
import { Check, CirclePause, MessageCircleQuestion, X } from "lucide-react";
import { use } from "react";
import { SentFiles } from "@/features/chat/components/files";
import type { ChatMessage } from "@/features/chat/model/messages";
import { TaskContext } from "@/features/chat/parts/thread-context";

const STANDS = {
  complete: "",
  stopped: " · stopped",
  asks: " · asks a question",
  undecided: " · waits for a decision",
  paused: " · Paused",
};

/** Why the agent speaks again: its tasks are back with results or with a question. */
export function Results({
  results: { done, waiting },
}: {
  results: NonNullable<Extract<ChatMessage, { role: "user" }>["results"]>;
}) {
  const tasks = use(TaskContext)?.conversation.tasks ?? [];
  const rows = [...done, ...waiting].map((it) => ({
    ...it,
    task: tasks.find(({ id }) => id === it.taskId),
  }));
  const title = done.length > 0 ? "Results came back" : "A question came back";
  return (
    <MessagePrimitive.Root className="flex flex-col items-start gap-1">
      <p className="px-2 text-xs text-muted-foreground">{title}</p>
      <ul
        aria-label={title}
        className="flex max-w-[85%] flex-col gap-1 rounded-[22px] border px-[18px] py-2.5 text-sm sm:max-w-[70%]"
      >
        {rows.map(({ taskId, state, task }) => {
          const Icon =
            state === "complete"
              ? Check
              : state === "stopped"
                ? X
                : state === "asks"
                  ? MessageCircleQuestion
                  : CirclePause;
          return (
            <li
              key={taskId}
              className={`flex items-start gap-2 wrap-anywhere ${state === "complete" ? "" : "text-muted-foreground"}`}
            >
              <Icon aria-hidden className="mt-1 size-3.5 shrink-0" />
              <span>
                {task ? `${task.agent.name} · ${task.title}` : "A task"}
                {STANDS[state]}
              </span>
            </li>
          );
        })}
      </ul>
      <SentFiles files={done.flatMap(({ files }) => files)} isMine={false} />
    </MessagePrimitive.Root>
  );
}
