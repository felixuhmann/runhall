import type { Conversation, Task } from "@company/shared";
import { ChevronRight, Cpu, Play, RotateCcw, Square } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { useSteerTask } from "@/features/chat/api/mutations";
import { useFindPaused } from "@/features/chat/api/tasks";
import { SendFailed } from "@/features/chat/components/send-failed";
import { choicesFor } from "@/features/chat/model/task";
import { labelOfTask, timeTaken } from "@/features/chat/model/task-text";
import type { Open } from "@/features/chat/parts/thread-context";
import { AgentFace } from "@/features/people/parts/names";
import { useNow } from "@/hooks/use-now";
import { useShell } from "@/hooks/use-shell";
import { blockedIn, codeOf, providerOf } from "@/lib/api/refusal";

function TimeTaken({ task }: { task: Task }) {
  const now = useNow(task.endedAt ? null : 1000);
  return <span className="tabular-nums">{timeTaken(task, now)}</span>;
}

function Action({
  icon: Icon,
  label,
  title,
  isQuiet = false,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  /** What it is about, for people who do not see the row. */
  title: string;
  isQuiet?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="sm"
      variant={isQuiet ? "ghost" : "outline"}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon aria-hidden data-icon="inline-start" className={isQuiet ? "fill-current" : undefined} />
      {label}
    </Button>
  );
}

export function TaskRow({ caller, task, open }: { caller: Conversation; task: Task; open: Open }) {
  const { workspace } = useShell();
  const { conversationId, title, agent, reason } = task;
  const change = useSteerTask(workspace.id, caller.id, task.id);
  // After a refused Continue it is the thread that was refused, not the one this row names.
  const blocked = blockedIn(change.error);
  const find = useFindPaused(workspace.id, caller, task, {
    blocked,
    onFound: (found) => {
      open(found.task, found.from);
      change.reset();
    },
  });
  const choices = choicesFor(task, {
    isRefused: blocked !== undefined,
    isOutOfReach: !conversationId || find.data === null || codeOf(find.error) === "not_found",
  });
  const steer = (action: "stop" | "continue") => {
    find.reset();
    change.mutate(action);
  };
  const isBusy = change.isPending || find.isPending;
  const again = choices.triesAgain ? "Try again" : "Continue";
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
            {labelOfTask(task)} · <TimeTaken task={task} />
            {conversationId || reason === "deleted" ? null : " · You cannot open it"}
          </span>
        </span>
        {conversationId ? (
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        ) : null}
      </button>
      <span className="ml-auto flex flex-wrap justify-end gap-1">
        {choices.mayContinue ? (
          <Action
            icon={choices.triesAgain ? RotateCcw : Play}
            label={again}
            title={`${again} ${title}`}
            disabled={isBusy}
            onClick={() => {
              if (choices.goesOnThere) {
                find.mutate();
              } else {
                steer("continue");
              }
            }}
          />
        ) : null}
        {choices.mayPick ? (
          <Action
            icon={Cpu}
            label="Pick another model"
            title={`Pick another model for ${title}`}
            disabled={isBusy}
            onClick={() => find.mutate()}
          />
        ) : null}
        {choices.mayStop ? (
          <Action
            icon={Square}
            label="Stop"
            title={`Stop ${title}`}
            isQuiet
            disabled={change.isPending}
            onClick={() => steer("stop")}
          />
        ) : null}
      </span>
      <NotSteered error={change.error} usedUp={choices.usedUp} />
      {choices.needsHelp ? (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          Ask someone who can open the thread with{" "}
          {blocked?.agent ?? task.waitingOn?.name ?? agent.name} to{" "}
          {choices.isPlan ? "continue there" : "pick a model"}.
        </p>
      ) : null}
      {find.error && !choices.needsHelp ? <SendFailed error={find.error} /> : null}
    </li>
  );
}

/** Why it does not go on, or was not stopped. `usedUp` is the provider whose budget the task has used. */
function NotSteered({ error, usedUp }: { error: Error | null; usedUp: string | undefined }) {
  if (usedUp !== undefined && usedUp === providerOf(error)) {
    return <ErrorText>Still paused. Try again next month or with another model.</ErrorText>;
  }
  return error ? <SendFailed error={error} /> : null;
}
