import type { Agent, Routine, RoutineRun } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Clock, Maximize2, Pencil, Play, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { IconButton, IconLink } from "@/components/common/icon-button";
import { PanelEdge } from "@/components/common/panel-edge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { onlyMePath } from "@/features/agents/model/address";
import { conversationPath } from "@/features/chat/model/address";
import { useStart } from "@/features/routines/api/mutations";
import { routineQuery } from "@/features/routines/api/queries";
import { AddSuggested } from "@/features/routines/components/add-suggested";
import { EditRoutine } from "@/features/routines/components/edit-routine";
import { routinePath, runName, whyOf, writing } from "@/features/routines/model/routines";
import { useInChat } from "@/features/routines/parts/form/use-in-chat";
import { MissingRoutine } from "@/features/routines/parts/missing-routine";
import {
  Instruction,
  Part,
  RoutineFacts,
  RoutineStanding,
} from "@/features/routines/parts/routine-facts";
import { RoutineNotices } from "@/features/routines/parts/routine-notices";
import { RunOutcome } from "@/features/routines/parts/run-outcome";
import { TrashRoutine } from "@/features/routines/parts/trash-routine";
import {
  useOpenRoutine,
  useOpenSuggestion,
  useRoutineAt,
  useSuggestionAt,
} from "@/features/routines/parts/use-routine-at";
import { useWaiting } from "@/features/routines/parts/use-waiting";
import { useFoldedThreads } from "@/features/threads/parts/threads-button";
import { ROUTINE, usePanel } from "@/hooks/use-panel";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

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
  const [editing, setEditing] = useState<string | null>(null);
  const suggestionId = useOpenSuggestion();
  const suggestionAt = useSuggestionAt();
  const changeInChat = useChangeInChat({ agent, isShared, isBeside });
  const opened = routineId ? (
    <OpenRoutine
      key={routineId}
      routineId={routineId}
      agent={agent}
      close={close}
      onEdit={() => {
        setEditing(routineId);
      }}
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
          // Two dialogs that stand beside each other would fight for the focus.
          open={routineId !== null && editing === null}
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
      {suggestionId ? (
        <AddSuggested
          key={suggestionId}
          id={suggestionId}
          onClose={() => void navigate(suggestionAt(null))}
        />
      ) : null}
      {editing ? (
        <EditRoutine
          routineId={editing}
          onClose={() => {
            setEditing(null);
          }}
          onChat={changeInChat}
        />
      ) : null}
    </div>
  );
}

/** Asks for the change in the open thread, if its agent can see the routine there. */
function useChangeInChat({
  agent,
  isShared,
  isBeside,
}: {
  agent: Of;
  isShared: boolean;
  isBeside: boolean;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const at = useRoutineAt();
  const askItsAgent = useInChat();
  return (routine: Routine, text: string) => {
    // A link can open one of another agent here.
    if (routine.agent.id !== agent.id) {
      askItsAgent({ agentId: routine.agent.id, isShared: routine.isShared }, text);
      return;
    }
    // Its agent sees a routine for one person only where nobody else reads.
    const isElsewhere = isShared && !routine.isShared;
    void navigate(
      isElsewhere
        ? onlyMePath(workspace.id, agent.id) + (isBeside ? `&routine=${routine.id}` : "")
        : at(isBeside ? routine.id : null),
      { state: writing(text) },
    );
  };
}

interface Opened {
  agent: Of;
  close: () => void;
  onEdit: () => void;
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
        {isGone ? null : (
          <IconLink
            icon={Maximize2}
            label="Open its page"
            to={routinePath(workspace.id, routineId)}
          />
        )}
        <IconButton label="Close routine" onClick={opened.close}>
          <X aria-hidden />
        </IconButton>
      </div>
      {isGone ? (
        <MissingRoutine id={routineId} />
      ) : (
        <Loaded query={query}>{(routine) => <Details {...opened} routine={routine} />}</Loaded>
      )}
    </>
  );
}

/** One of its last runs. All of them stand on its page. */
function Run({ run, routine, isMine }: { run: RoutineRun; routine: Routine; isMine: boolean }) {
  const { workspace } = useShell();
  const { conversationId } = run;
  const why = whyOf(run, routine.pausedBecause);
  const name = runName(run);
  return (
    <li>
      <div className="flex items-center justify-between gap-2">
        {conversationId ? (
          <Link
            to={conversationPath(workspace.id, routine.agent.id, conversationId)}
            className="min-w-0 wrap-anywhere underline underline-offset-4"
          >
            {name}
          </Link>
        ) : (
          <span className="min-w-0 wrap-anywhere">{name}</span>
        )}
        <RunOutcome run={run} isMine={isMine} />
      </div>
      {why ? <p className="text-xs wrap-anywhere text-muted-foreground">{why}</p> : null}
    </li>
  );
}

function Details({ routine, agent, close, onEdit }: Opened & { routine: Routine }) {
  const [isTrashing, setIsTrashing] = useState(false);
  const { id, instruction, runs } = routine;
  const start = useStart(id);
  const waiting = useWaiting(routine);
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
        {routine.agent.id === agent.id ? null : (
          <p className="text-muted-foreground">A routine of {routine.agent.name}</p>
        )}
        <RoutineStanding routine={routine} />
        <div className="grid gap-3 empty:hidden">
          <RoutineNotices routine={routine} onEdit={onEdit} />
        </div>
        <Instruction text={instruction} />
        <RoutineFacts routine={routine} />
        <Part title="Last runs">
          {runs.length === 0 ? (
            <p className="text-muted-foreground">No runs yet</p>
          ) : (
            <ul aria-label="Last runs" className="grid gap-2">
              {runs.map((run) => (
                <Run
                  key={run.id}
                  run={run}
                  routine={routine}
                  isMine={waiting.some(({ routineRun }) => routineRun?.id === run.id)}
                />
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
            setIsTrashing(true);
          }}
        >
          <Trash2 aria-hidden data-icon="inline-start" />
          Move to Trash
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
        <Button size="sm" variant="outline" onClick={onEdit}>
          <Pencil aria-hidden data-icon="inline-start" />
          Edit
        </Button>
      </div>
      <TrashRoutine
        routine={routine}
        isOpen={isTrashing}
        onOpenChange={setIsTrashing}
        onDone={close}
      />
    </>
  );
}
