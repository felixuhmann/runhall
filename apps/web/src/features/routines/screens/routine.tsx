import type { Routine } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { CopyLink } from "@/components/common/copy-link";
import { RowMenu } from "@/components/common/row-menu";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { agentsPath } from "@/features/agents/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { useStart } from "@/features/routines/api/mutations";
import { routineQuery } from "@/features/routines/api/queries";
import { EditRoutine } from "@/features/routines/components/edit-routine";
import { RunHistory } from "@/features/routines/components/run-history";
import { routinePath, routinesPath } from "@/features/routines/model/routines";
import { MissingRoutine } from "@/features/routines/parts/missing-routine";
import {
  Instruction,
  RoutineFacts,
  RoutineStanding,
} from "@/features/routines/parts/routine-facts";
import { RoutineNotices, showError } from "@/features/routines/parts/routine-notices";
import { TrashRoutine } from "@/features/routines/parts/trash-routine";
import { useShell } from "@/hooks/use-shell";

const useTrail = () => {
  const { workspace } = useShell();
  return [
    { label: "Agents", to: agentsPath(workspace.id) },
    { label: "Routines", to: routinesPath(workspace.id) },
  ];
};

/** Mounts again for each routine, so that its title gets the focus. */
export function RoutineScreen() {
  const { routineId = "" } = useParams();
  const { workspace } = useShell();
  const trail = useTrail();
  const query = useQuery(routineQuery(workspace.id, routineId));
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <>
      <Shown
        query={query}
        missing={
          <Screen title="Routine" trail={trail}>
            <MissingRoutine id={routineId} />
          </Screen>
        }
      >
        {(routine) => (
          <Details
            key={routine.id}
            routine={routine}
            onEdit={() => {
              setEditing(routine.id);
            }}
          />
        )}
      </Shown>
      {editing ? (
        <EditRoutine
          routineId={editing}
          onClose={() => {
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}

interface Props {
  routine: Routine;
  onEdit: () => void;
}

function Details({ routine, onEdit }: Props) {
  const trail = useTrail();
  const { name, agent, instruction } = routine;
  return (
    <Screen
      title={name}
      mark={<AgentFace face={agent.face} />}
      trail={trail}
      isDocument
      description={`A routine of ${agent.name}`}
      actions={<Actions routine={routine} onEdit={onEdit} />}
    >
      <div className="grid gap-3">
        <RoutineStanding routine={routine} />
        <RoutineNotices routine={routine} onEdit={onEdit} />
      </div>
      <div className="@container text-sm">
        <div className="flex flex-col rounded-xl border @lg:flex-row">
          <div className="min-w-0 flex-1 p-4">
            <Instruction text={instruction} />
          </div>
          <div className="grid shrink-0 content-start gap-4 border-t p-4 @lg:w-60 @lg:border-t-0 @lg:border-l">
            <RoutineFacts routine={routine} />
          </div>
        </div>
      </div>
      <RunHistory routine={routine} />
    </Screen>
  );
}

function Actions({ routine, onEdit }: Props) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isTrashing, setIsTrashing] = useState(false);
  const start = useStart(routine.id);
  return (
    <>
      <CopyLink path={routinePath(workspace.id, routine.id)} />
      <PendingButton
        icon={Play}
        size="sm"
        variant="outline"
        pending={start.isPending}
        onClick={() => {
          start.mutate(undefined, { onError: showError });
        }}
      >
        <span className="max-md:sr-only">Run now</span>
      </PendingButton>
      <Button size="sm" variant="outline" onClick={onEdit}>
        <Pencil aria-hidden data-icon="inline-start" />
        <span className="max-md:sr-only">Edit</span>
      </Button>
      <RowMenu name={routine.name}>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            setIsTrashing(true);
          }}
        >
          <Trash2 aria-hidden />
          Move to Trash
        </DropdownMenuItem>
      </RowMenu>
      <TrashRoutine
        routine={routine}
        isOpen={isTrashing}
        onOpenChange={setIsTrashing}
        onDone={() => void navigate(routinesPath(workspace.id), { replace: true })}
      />
    </>
  );
}
