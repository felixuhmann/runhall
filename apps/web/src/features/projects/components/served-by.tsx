import { endpoints } from "@company/shared";
import type { Objective, ProjectSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, Plus, RotateCcw, X } from "lucide-react";
import { useRef, useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText, Loading } from "@/components/common/feedback";
import { RowMenu } from "@/components/common/row-menu";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { projectsQuery } from "@/features/projects/api/queries";
import { ProjectTable } from "@/features/projects/components/project-table";
import { useProjectEdit } from "@/features/projects/hooks/use-project-edit";
import { countProjects } from "@/features/projects/model/projects";
import { ProjectProgress } from "@/features/projects/parts/project-progress";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

/** How many of its projects are completed. That does not complete the objective. */
export const ObjectiveProgress = ({ objective: { progress } }: { objective: Objective }) => (
  <section aria-label="Progress" className="mt-6 grid content-start gap-3 text-sm">
    <h2 className="text-muted-foreground tabular-nums">Progress · {countProjects(progress)}</h2>
    {progress.of > 0 ? (
      <ProjectProgress
        label="Whole objective"
        progress={progress}
        words={countProjects(progress)}
      />
    ) : null}
  </section>
);

/** The projects that serve an objective. A canceled one is listed, and not counted. */
export function ServedBy({ objective }: { objective: Objective }) {
  const { projects } = objective;
  const [isPicking, setIsPicking] = useState(false);
  const [removing, setRemoving] = useState<ProjectSummary | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const edit = useProjectEdit(objective);
  return (
    <section aria-label="Projects" className="mt-4 grid grid-cols-1 gap-2">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 font-semibold">Projects</h2>
        <PendingButton
          ref={addButton}
          icon={Plus}
          pending={edit.isPending}
          variant="ghost"
          size="sm"
          onClick={() => {
            edit.forget();
            setIsPicking(true);
          }}
        >
          Add project
        </PendingButton>
      </div>
      {edit.refusal ? (
        <p role="alert" className="text-sm wrap-anywhere text-destructive">
          {edit.refusal}
        </p>
      ) : null}
      {projects.length > 0 ? (
        <ProjectTable
          kind="project"
          rows={projects}
          menu={(project) => (
            <RowMenu name={project.name}>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => {
                  setRemoving(project);
                }}
              >
                <X />
                Remove from objective
              </DropdownMenuItem>
            </RowMenu>
          )}
        />
      ) : (
        <p className="text-sm text-muted-foreground">No project serves this objective yet.</p>
      )}
      {isPicking ? (
        <AddProject
          without={new Set(projects.map(({ id }) => id))}
          onPick={(projectId) => {
            void edit.send({ property: "project", projectId, isServed: true });
          }}
          onClose={() => {
            setIsPicking(false);
          }}
        />
      ) : null}
      {removing ? (
        <RemoveProject
          objective={objective}
          project={removing}
          onClose={() => {
            setRemoving(null);
          }}
          onDone={() => {
            addButton.current?.focus();
          }}
        />
      ) : null}
    </section>
  );
}

function RemoveProject({
  objective,
  project: { id: projectId, name },
  onClose,
  onDone,
}: {
  objective: Objective;
  project: ProjectSummary;
  onClose: () => void;
  onDone: () => void;
}) {
  const { workspace } = useShell();
  const remove = useChange(workspace.id, () =>
    call(
      endpoints.changeObjective,
      { workspaceId: workspace.id, objectiveId: objective.id },
      { property: "project", projectId, isServed: false },
    ),
  );
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={X}
      title={`Remove ${name} from this objective?`}
      body={`It no longer counts for ${objective.name}. The project stays.`}
      action="Remove from objective"
      mutation={remove}
      onDone={onDone}
    />
  );
}

function AddProject({
  without,
  onPick,
  onClose,
}: {
  without: ReadonlySet<string>;
  onPick: (projectId: string) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { data, error, isFetching, refetch } = useQuery(projectsQuery(workspace.id));
  const [text, setText] = useState("");
  const others = data?.filter(({ id }) => !without.has(id)) ?? [];
  const wanted = text.trim().toLowerCase();
  const found = others.filter(({ name }) => name.toLowerCase().includes(wanted));
  return (
    <CommandDialog open onOpenChange={onClose} title="Add project" description="Choose a project.">
      {data ? (
        <Command shouldFilter={false} label="Add project">
          <CommandInput value={text} onValueChange={setText} placeholder="Find a project…" />
          <CommandList>
            <CommandEmpty>
              {others.length > 0 ? "No project matches." : "No more projects to add."}
            </CommandEmpty>
            {found.map(({ id, name }) => (
              <CommandItem
                key={id}
                value={id}
                onSelect={() => {
                  onClose();
                  onPick(id);
                }}
              >
                <Box aria-hidden />
                <span className="truncate">{name}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      ) : error ? (
        <div className="grid justify-items-start gap-3 p-4">
          <ErrorText>The projects did not load.</ErrorText>
          <PendingButton icon={RotateCcw} pending={isFetching} onClick={() => void refetch()}>
            Try again
          </PendingButton>
        </div>
      ) : (
        <Loading />
      )}
    </CommandDialog>
  );
}
