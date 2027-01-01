import { useQuery } from "@tanstack/react-query";
import { Square, SquareTerminal } from "lucide-react";
import { use } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { useStopCommand } from "@/features/chat/api/mutations";
import { commandQuery } from "@/features/chat/api/queries";
import { Opens } from "@/features/chat/components/messages/work/opens";
import { Output, StepResult } from "@/features/chat/components/messages/work/step-result";
import { wasLeft } from "@/features/chat/model/work";
import type { CommandWork } from "@/features/chat/model/work";
import { commandName, shortCommand, troubleOf } from "@/features/chat/model/work-text";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** How the command stands now. Only one that its agent left has to be asked for. */
function useCommand(entry: CommandWork, conversationId: string) {
  const { workspace } = useShell();
  const awaited = entry.kind === "running" ? entry.command : null;
  const { id, command } = entry.kind === "running" ? entry.command : entry.change;
  const stored = entry.kind === "running" ? null : entry.change.outcome;
  const isLeft = wasLeft(entry);
  const query = commandQuery(workspace.id, conversationId, id);
  const { data: now } = useQuery({ ...query, enabled: isLeft });
  const outcome = isLeft ? now?.outcome : (stored ?? { kind: "running" as const });
  return {
    id,
    command,
    awaited,
    outcome,
    isRunning: outcome?.kind === "running" && !awaited?.isWaiting,
    /** What it wrote so far. */
    latest: awaited ?? (isLeft && now?.outcome.kind !== "unknown" ? now : null),
  };
}

/**
 * A command as it stands now. While it runs, anyone in the thread can stop it, also when its agent
 * went on without it. One that opened while it ran stays open once it has ended.
 */
export function CommandLine({ entry }: { entry: CommandWork }) {
  const { workspace } = useShell();
  const conversationId = use(TaskContext)?.conversation.id ?? "";
  const { id, command, awaited, outcome, isRunning, latest } = useCommand(entry, conversationId);
  const stop = useStopCommand(workspace.id, conversationId, id);
  const trouble = outcome ? troubleOf(outcome) : null;
  return (
    <div className="grid grid-cols-1 gap-2">
      <Opens
        icon={SquareTerminal}
        label={
          awaited?.isWaiting
            ? `Waiting to run ${shortCommand(command)}`
            : commandName(command, outcome)
        }
        isOpen={awaited !== null}
        action={
          isRunning ? (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Stop ${shortCommand(command)}`}
              disabled={stop.isPending}
              onClick={() => stop.mutate()}
            >
              <Square aria-hidden data-icon="inline-start" className="fill-current" />
              Stop
            </Button>
          ) : null
        }
      >
        <div className="grid gap-3">
          <pre
            aria-label="Command"
            className="font-mono text-xs wrap-anywhere whitespace-pre-wrap text-foreground"
          >
            {command}
          </pre>
          {trouble}
          {latest && !trouble ? <Output text={latest.output} isRunning={isRunning} /> : null}
          {entry.kind === "result" && !latest && !trouble ? (
            <StepResult position={entry.position} place={0} isOutput />
          ) : null}
        </div>
      </Opens>
      {stop.error ? <ErrorText>{explain(stop.error)}</ErrorText> : null}
    </div>
  );
}
