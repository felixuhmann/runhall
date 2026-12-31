import { endpoints, runsInWords, whenInWords, zoneInWords } from "@company/shared";
import type { Agent, Routine, RoutineRun } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Clock,
  Laptop,
  Lock,
  MessageSquare,
  Pencil,
  Play,
  Trash2,
  Users,
  X,
  Zap,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { PanelEdge } from "@/components/common/panel-edge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { onlyMePath } from "@/features/agents/model/agents";
import { conversationPath } from "@/features/chat/model/conversations";
import {
  canRun,
  describePause,
  routineStates,
  runName,
  runStates,
  useOpenRoutine,
  useRoutineAt,
  whyOf,
  writing,
} from "@/features/routines/model/routines";
import { RoutineSwitch } from "@/features/routines/parts/routine-switch";
import { useFoldedThreads } from "@/features/threads/components/threads-sidebar";
import { ROUTINE, usePanel } from "@/hooks/use-panel";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api/call";
import { explain, formatDay } from "@/lib/messages";
import { routineQuery, useChange, useRoutineChange } from "@/lib/queries";

type Of = Pick<Agent, "id" | "name">;

/** Beside a chat with this agent, as long as the address names a routine. */
export function RoutineSpace({
  agent,
  isShared,
  children,
}: {
  agent: Of;
  /** Whether others read what someone writes here. */
  isShared: boolean;
  children: ReactNode;
}) {
  const routineId = useOpenRoutine();
  const at = useRoutineAt();
  const navigate = useNavigate();
  const panel = usePanel(ROUTINE);
  const isBeside = routineId !== null && panel.hasRoom;
  // Also before there is room, because folding them can make it.
  useFoldedThreads(routineId !== null);
  const close = () => void navigate(at(null));
  const opened = routineId ? (
    <OpenRoutine
      key={routineId}
      routineId={routineId}
      agent={agent}
      isShared={isShared}
      isBeside={isBeside}
      close={close}
    />
  ) : null;
  return (
    <div ref={panel.space} className="flex h-full min-h-0">
      <div className="min-w-0 flex-1">{children}</div>
      {isBeside ? (
        <aside
          aria-label="Routine"
          style={{ width: panel.width }}
          className="relative flex shrink-0 flex-col border-l bg-background text-sm"
        >
          <PanelEdge label="the routine" side="right" panel={{ ...panel, setIsOpen: close }} />
          {opened}
        </aside>
      ) : (
        <Sheet
          open={routineId !== null}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              close();
            }
          }}
        >
          <SheetContent showCloseButton={false} className="data-[side=right]:w-full">
            <SheetTitle className="sr-only">Routine</SheetTitle>
            <SheetDescription className="sr-only">Of {agent.name}</SheetDescription>
            <div className="flex min-h-0 flex-1 flex-col">{opened}</div>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

interface Opened {
  agent: Of;
  isShared: boolean;
  isBeside: boolean;
  close: () => void;
}

function OpenRoutine({ routineId, ...opened }: Opened & { routineId: string }) {
  const { workspace } = useShell();
  const query = useQuery(routineQuery(workspace.id, routineId));
  const isGone = codeOf(query.error) === "not_found";
  return (
    <>
      <div className="flex min-h-13 shrink-0 items-center gap-2 border-b py-2 pr-3 pl-4">
        <Clock aria-hidden className="size-4 shrink-0" />
        <h2 className="min-w-0 flex-1 font-semibold wrap-anywhere">
          {(isGone ? undefined : query.data?.name) ?? "Routine"}
        </h2>
        <Button size="icon-sm" variant="ghost" aria-label="Close routine" onClick={opened.close}>
          <X aria-hidden />
        </Button>
      </div>
      {isGone ? (
        <p className="p-4 text-muted-foreground">
          This routine was deleted, or it is not for you. What its runs did stays in their threads.
        </p>
      ) : (
        <Loaded query={query}>{(routine) => <Details {...opened} routine={routine} />}</Loaded>
      )}
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-1.5">
      <h3 className="text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Run({
  run,
  agentId,
  pausedBecause,
}: {
  run: RoutineRun;
  agentId: string;
  pausedBecause: Routine["pausedBecause"];
}) {
  const { workspace } = useShell();
  const { conversationId, state } = run;
  const why = whyOf(run, pausedBecause);
  const name = runName(run);
  return (
    <li>
      <div className="flex items-center justify-between gap-2">
        {conversationId ? (
          <Link
            to={conversationPath(workspace.id, agentId, conversationId)}
            className="min-w-0 wrap-anywhere underline underline-offset-4"
          >
            {name}
          </Link>
        ) : (
          <span className="min-w-0 wrap-anywhere">{name}</span>
        )}
        <Badge variant={state === "done" ? "outline" : "secondary"}>
          {state === "waits" && run.computer ? "Waiting for a computer" : runStates[state]}
        </Badge>
      </div>
      {why ? <p className="text-xs wrap-anywhere text-muted-foreground">{why}</p> : null}
    </li>
  );
}

function Details({ routine, agent, isShared, isBeside, close }: Opened & { routine: Routine }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const at = useRoutineAt();
  const [isDeleting, setIsDeleting] = useState(false);
  const { id, name, instruction, when, nextAt, state } = routine;
  const { pausedBecause, computer, runsLeft, answersIn } = routine;
  const pause = pausedBecause && describePause(pausedBecause);
  const target = { workspaceId: workspace.id, routineId: id };
  const start = useRoutineChange(workspace.id, () =>
    call(endpoints.startRoutine, target, { runId: crypto.randomUUID() }),
  );
  const remove = useChange(workspace.id, () => call(endpoints.deleteRoutine, target, null));
  const edit = () => {
    // Its agent sees a routine for one person only where nobody else reads.
    const isElsewhere = isShared && !routine.isShared;
    void navigate(
      isElsewhere
        ? onlyMePath(workspace.id, agent.id) + (isBeside ? `&routine=${id}` : "")
        : at(isBeside ? id : null),
      { state: writing(`Edit your routine “${name}”: `) },
    );
  };
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          {canRun(routine) ? <RoutineSwitch routine={routine} /> : null}
          <div>
            <p>{routineStates[state]}</p>
            {nextAt ? <p className="text-muted-foreground">Next run: {formatDay(nextAt)}</p> : null}
          </div>
        </div>
        {pause ? (
          <div role="status" className="grid gap-1 rounded-lg border bg-muted/40 px-3 py-2">
            <p className="font-medium wrap-anywhere">{pause.title}</p>
            <p className="wrap-anywhere text-muted-foreground">
              {pause.why}
              {canRun(routine) ? " Switch it on again once that is solved." : null}
            </p>
          </div>
        ) : null}
        <Part title="Instruction">
          <p className="wrap-anywhere whitespace-pre-wrap">{instruction}</p>
        </Part>
        <Part title="When to run">
          <ul className="grid gap-1.5">
            {when.map((start, index) => (
              <li key={index} className="flex gap-2">
                {start.on === "event" ? (
                  <Zap aria-hidden className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <Clock aria-hidden className="mt-0.5 size-4 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="wrap-anywhere">{whenInWords(start)}</p>
                  {start.on === "event" ? null : (
                    <p className="text-muted-foreground">{zoneInWords(start.timeZone)}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {runsLeft ? <p className="text-muted-foreground">{runsInWords(runsLeft)}</p> : null}
        </Part>
        {answersIn ? (
          <Part title="Answers in">
            <p className="flex gap-2">
              <MessageSquare aria-hidden className="mt-0.5 size-4 shrink-0" />
              <Link
                to={conversationPath(workspace.id, agent.id, answersIn)}
                className="underline underline-offset-4"
              >
                The thread where someone asked for it
              </Link>
            </p>
          </Part>
        ) : null}
        <Part title="Who can use it">
          <p className="flex gap-2">
            {routine.isShared ? (
              <Users aria-hidden className="mt-0.5 size-4 shrink-0" />
            ) : (
              <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
            )}
            <span className="wrap-anywhere">
              {routine.isShared ? `Everyone with access to ${agent.name}` : "Only me"}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            This never changes. For other people, ask for a new routine.
          </p>
        </Part>
        {computer ? (
          <Part title="Where it runs">
            <p className="flex gap-2">
              <Laptop aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span className="wrap-anywhere">
                {computer.name ?? "On a computer that was disconnected, so its runs fail"}
              </span>
            </p>
          </Part>
        ) : null}
        <Part title="Last runs">
          {routine.runs.length === 0 ? (
            <p className="text-muted-foreground">No runs yet</p>
          ) : (
            <ul aria-label="Last runs" className="grid gap-2">
              {routine.runs.map((run) => (
                <Run key={run.id} run={run} agentId={agent.id} pausedBecause={pausedBecause} />
              ))}
            </ul>
          )}
        </Part>
      </div>
      {start.error ? (
        <div className="px-4 pb-3">
          <ErrorText>{explain(start.error)}</ErrorText>
        </div>
      ) : null}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-3">
        <Button
          size="sm"
          variant="outline"
          className="mr-auto"
          onClick={() => {
            setIsDeleting(true);
          }}
        >
          <Trash2 aria-hidden data-icon="inline-start" />
          Delete
        </Button>
        <PendingButton
          icon={Play}
          size="sm"
          variant="outline"
          pending={start.isPending}
          onClick={() => {
            start.mutate();
          }}
        >
          Run now
        </PendingButton>
        <Button size="sm" variant="outline" onClick={edit}>
          <Pencil aria-hidden data-icon="inline-start" />
          Edit
        </Button>
      </div>
      <Confirm
        icon={Trash2}
        isOpen={isDeleting}
        onOpenChange={setIsDeleting}
        title={`Delete ${name}?`}
        body={`${
          routine.isShared
            ? `It goes for everyone with access to ${agent.name}`
            : "It does not run any more"
        }${
          answersIn
            ? ". The thread where it answers stays, with a run that works there and all cards."
            : ", and a run that works or waits ends, unless someone wrote in it. The threads of runs that had something to say stay. The others can no longer be found."
        } You cannot undo this.`}
        action="Delete routine"
        mutation={remove}
        onDone={close}
      />
    </>
  );
}
