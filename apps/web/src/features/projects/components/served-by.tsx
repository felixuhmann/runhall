import type { Objective, ProjectSummary } from "@company/shared";
import { Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { SmallError } from "@/components/common/feedback";
import { RowMenu } from "@/components/common/row-menu";
import { SideSection } from "@/components/common/side-section";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useRemoveFromObjective } from "@/features/projects/api/mutations";
import { AddProject } from "@/features/projects/components/add-project";
import { ProjectTable } from "@/features/projects/components/project-table";
import { useProjectEdit } from "@/features/projects/hooks/use-project-edit";
import { countProjects } from "@/features/projects/model/progress";
import { ProjectProgress } from "@/features/projects/parts/project-progress";
import { useShell } from "@/hooks/use-shell";

/** How many of its projects are completed. That does not complete the objective. */
export const ObjectiveProgress = ({ objective: { progress } }: { objective: Objective }) => (
  <SideSection
    label="Progress"
    title={<span className="tabular-nums">Progress · {countProjects(progress)}</span>}
    className="gap-3"
  >
    {progress.of > 0 ? (
      <ProjectProgress
        label="Whole objective"
        progress={progress}
        words={countProjects(progress)}
      />
    ) : null}
  </SideSection>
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
      <SmallError>{edit.refusal}</SmallError>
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
  const remove = useRemoveFromObjective(workspace.id, objective.id, projectId);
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
