import type { Routine } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Clock, FileQuestion, Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { RowMenu } from "@/components/common/row-menu";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { agentsPath } from "@/features/agents/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { routineQuery } from "@/features/routines/api/queries";
import { useStart } from "@/features/routines/api/routines";
import { RunHistory } from "@/features/routines/components/run-history";
import { useEdit } from "@/features/routines/hooks/use-edit";
import { routinesPath } from "@/features/routines/model/routines";
import { DeleteRoutine } from "@/features/routines/parts/delete-routine";
import {
  Instruction,
  RoutineFacts,
  RoutineStanding,
} from "@/features/routines/parts/routine-facts";
import { RoutineNotices, showError } from "@/features/routines/parts/routine-notices";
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
  return (
    <Shown
      query={query}
      missing={
        <Screen title="Routine" trail={trail}>
          <EmptyState
            icon={FileQuestion}
            title="This routine is not here"
            body="It was deleted, or it is not for you. What its runs did stays in their threads."
          >
            <LinkButton icon={Clock} size="sm" to={routinesPath(workspace.id)}>
              All routines
            </LinkButton>
          </EmptyState>
        </Screen>
      }
    >
      {(routine) => <Details key={routine.id} routine={routine} />}
    </Shown>
  );
}

function Details({ routine }: { routine: Routine }) {
  const trail = useTrail();
  const { name, agent, instruction } = routine;
  const edit = useEdit(routine);
  return (
    <Screen
      title={name}
      mark={<AgentFace face={agent.face} />}
      trail={trail}
      isDocument
      description={`A routine of ${agent.name}`}
      actions={<Actions routine={routine} />}
    >
      <div className="grid gap-3">
        <RoutineStanding routine={routine} />
        <RoutineNotices routine={routine} onEdit={edit} />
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

function Actions({ routine }: { routine: Routine }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isDeleting, setIsDeleting] = useState(false);
  const start = useStart(routine.id);
  const edit = useEdit(routine);
  return (
    <>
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
      <Button size="sm" variant="outline" onClick={edit}>
        <Pencil aria-hidden data-icon="inline-start" />
        <span className="max-md:sr-only">Edit</span>
      </Button>
      <RowMenu name={routine.name}>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            setIsDeleting(true);
          }}
        >
          <Trash2 aria-hidden />
          Delete
        </DropdownMenuItem>
      </RowMenu>
      <DeleteRoutine
        routine={routine}
        isOpen={isDeleting}
        onOpenChange={setIsDeleting}
        onDone={() => void navigate(routinesPath(workspace.id), { replace: true })}
      />
    </>
  );
}
