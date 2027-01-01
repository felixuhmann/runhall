import type { ListedRoutine, Routine, RoutineTrouble } from "@company/shared";
import {
  Check,
  CircleAlert,
  Hand,
  MessageSquare,
  Pencil,
  Play,
  Plug,
  RotateCcw,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import { agentSettingsPath } from "@/features/agents/model/address";
import { conversationPath } from "@/features/chat/model/address";
import { placeOf } from "@/features/requests/model/requests";
import { useRead, useRetry, useStart } from "@/features/routines/api/mutations";
import {
  describeTrouble,
  hasFailed,
  nextText,
  outcomeText,
  whyOf,
} from "@/features/routines/model/routines";
import { useWaiting } from "@/features/routines/parts/use-waiting";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export const showError = (error: Error) => {
  toast.error(explain(error));
};

function Notice({
  icon: Icon,
  tone,
  title,
  why,
  children,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  why: string | null;
  children: ReactNode;
}) {
  return (
    <div role="status" className="flex gap-3 rounded-xl border p-4 text-sm">
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${tone}`} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-60 wrap-anywhere">
          <p className="font-medium">{title}</p>
          {why ? <p className="whitespace-pre-wrap text-muted-foreground">{why}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">{children}</div>
      </div>
    </div>
  );
}

function OpenThread({ to }: { to: string }) {
  return (
    <LinkButton icon={MessageSquare} variant="outline" size="sm" to={to}>
      Open thread
    </LinkButton>
  );
}

/** What waits or went wrong, and what someone can do about it. Nothing while it does its work. */
export function RoutineNotices({ routine, onEdit }: { routine: Routine; onEdit: () => void }) {
  const { trouble, pausedBecause } = routine;
  // Read or not, it does not run until someone does something about it.
  const paused: Array<RoutineTrouble> = pausedBecause
    ? [{ kind: "paused", reason: pausedBecause, at: "" }]
    : [];
  const items = [...paused, ...trouble.filter(({ kind }) => kind !== "paused")];
  return (
    <>
      <WaitingNotice routine={routine} />
      {items.map((item, index) => (
        <TroubleNotice key={item.kind} item={item} routine={routine} onEdit={onEdit}>
          {trouble.length > 0 && index === items.length - 1 ? (
            <MarkAsRead routine={routine} />
          ) : null}
        </TroubleNotice>
      ))}
    </>
  );
}

/** Reads all of its trouble at once. */
function MarkAsRead({ routine }: { routine: ListedRoutine }) {
  const read = useRead(routine);
  return (
    <PendingButton
      icon={Check}
      variant="outline"
      size="sm"
      pending={read.isPending}
      onClick={() => {
        read.mutate(undefined, { onError: showError });
      }}
    >
      Mark as read
    </PendingButton>
  );
}

const waitsInWords = (count: number) =>
  count === 1 ? "1 request waits for you" : `${count} requests wait for you`;

function WaitingNotice({ routine }: { routine: Routine }) {
  const { workspace } = useShell();
  const waiting = useWaiting(routine);
  const [first, ...more] = waiting;
  const { agent, last } = routine;
  // What waits longer than the last run stays when the next one begins.
  const doEnd =
    routine.endsWithNext && waiting.every(({ routineRun }) => routineRun?.id === last?.id);
  const next = doEnd ? nextText(routine) : null;
  const path = (threadId: string) => conversationPath(workspace.id, agent.id, threadId);
  const end = next
    ? `${more.length > 0 ? "They end" : "It ends"} when the next run starts, ${next}.`
    : null;
  if (first) {
    const { card, thread } = first;
    return (
      <Notice
        icon={Hand}
        tone="text-waiting"
        title={waitsInWords(more.length + 1)}
        why={[more.length > 0 ? null : card.title, end].filter(Boolean).join("\n")}
      >
        <OpenThread to={`${path(thread.id)}#${placeOf(thread.id, card.id)}`} />
      </Notice>
    );
  }
  if (last?.state !== "waits" || !last.conversationId) {
    return null;
  }
  return (
    <Notice
      icon={Hand}
      tone="text-muted-foreground"
      title={outcomeText(last)}
      why={whyOf(last) ?? end}
    >
      <OpenThread to={path(last.conversationId)} />
    </Notice>
  );
}

/** What someone can do about it: give the agent its tool, change the routine, or run it again. */
function WayOut({
  item,
  routine,
  onEdit,
}: {
  item: RoutineTrouble;
  routine: ListedRoutine;
  onEdit: () => void;
}) {
  const { workspace } = useShell();
  const retry = useRetry(routine);
  const start = useStart(routine.id);
  const { agent } = routine;
  const isRetry = hasFailed({ trouble: [item] });
  const again = isRetry ? retry : start;
  if (item.kind === "unavailable") {
    return (
      <LinkButton
        icon={Plug}
        variant="outline"
        size="sm"
        to={`${agentSettingsPath(workspace.id, agent.id)}/tools`}
      >
        Tools of {agent.name}
      </LinkButton>
    );
  }
  if (item.kind === "paused" && !isRetry) {
    return (
      <Button variant="outline" size="sm" onClick={onEdit}>
        <Pencil aria-hidden data-icon="inline-start" />
        Edit
      </Button>
    );
  }
  return (
    <PendingButton
      icon={isRetry ? RotateCcw : Play}
      variant="outline"
      size="sm"
      pending={again.isPending}
      onClick={() => {
        again.mutate(undefined, { onError: showError });
      }}
    >
      {isRetry ? "Try again" : "Run now"}
    </PendingButton>
  );
}

function TroubleNotice({
  item,
  routine,
  onEdit,
  children,
}: {
  item: RoutineTrouble;
  routine: ListedRoutine;
  onEdit: () => void;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  const { line, why } = describeTrouble(item);
  const { agent } = routine;
  const threadId = "conversationId" in item ? item.conversationId : null;
  return (
    <Notice icon={CircleAlert} tone="text-destructive" title={line} why={why}>
      <WayOut item={item} routine={routine} onEdit={onEdit} />
      {threadId ? <OpenThread to={conversationPath(workspace.id, agent.id, threadId)} /> : null}
      {children}
    </Notice>
  );
}
