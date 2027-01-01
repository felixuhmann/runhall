import type { Milestone, MilestoneInput, Project } from "@company/shared";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { QuietButton } from "@/components/common/buttons";
import { RowMenu } from "@/components/common/row-menu";
import { SideSection } from "@/components/common/side-section";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DeleteMilestone } from "@/features/projects/components/delete-milestone";
import { MilestoneDialog } from "@/features/projects/components/milestone-dialog";
import { useProjectEdit } from "@/features/projects/hooks/use-project-edit";
import { valuesOf } from "@/features/projects/model/milestones";
import type { OpenMilestone } from "@/features/projects/model/milestones";
import { countOf, milestoneStatus } from "@/features/projects/model/progress";
import { ProjectProgress } from "@/features/projects/parts/project-progress";
import { ProjectStatusIcon } from "@/features/projects/parts/project-status";
import { formatDay } from "@/lib/format/time";

/** How far the project is, as a whole and for each milestone. */
export function ProjectMilestones({ project }: { project: Project }) {
  const { progress, milestones, milestoneDetails } = project;
  const [open, setOpen] = useState<OpenMilestone | null>(null);
  const [deleting, setDeleting] = useState<OpenMilestone<MilestoneInput> | null>(null);
  const edit = useProjectEdit(project);
  return (
    <SideSection
      label="Progress"
      title={
        <span className="tabular-nums">
          Progress · {countOf(progress, "issue")}
          {milestones.of > 0 ? ` · ${countOf(milestones, "milestone")}` : null}
        </span>
      }
      className="gap-3"
    >
      <ProjectProgress label="Whole project" progress={progress} />
      {milestoneDetails.length > 0 ? (
        <ul aria-label="Milestones" className="grid gap-3">
          {milestoneDetails.map((milestone) => (
            <MilestoneRow
              key={milestone.id}
              milestone={milestone}
              onEdit={() => {
                setOpen({ id: milestone.id, start: valuesOf(milestone) });
              }}
              onDelete={() => {
                setDeleting({ id: milestone.id, start: valuesOf(milestone) });
              }}
            />
          ))}
        </ul>
      ) : null}
      <div>
        <QuietButton
          onClick={() => {
            setOpen({ id: crypto.randomUUID(), start: null });
          }}
        >
          Add milestone
        </QuietButton>
      </div>
      {open ? (
        <MilestoneDialog
          key={open.id}
          open={open}
          edit={edit}
          onClose={() => {
            edit.forget();
            setOpen(null);
          }}
        />
      ) : null}
      {deleting ? (
        <DeleteMilestone
          project={project}
          milestone={deleting}
          onClose={() => {
            setDeleting(null);
          }}
        />
      ) : null}
    </SideSection>
  );
}

function MilestoneRow({
  milestone,
  onEdit,
  onDelete,
}: {
  milestone: Milestone;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { name, dueOn, progress } = milestone;
  return (
    <li className="grid gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <ProjectStatusIcon status={milestoneStatus(milestone)} />
        <span title={name} className="min-w-0 flex-1 truncate">
          {name}
        </span>
        <RowMenu name={name}>
          <DropdownMenuItem onClick={onEdit}>
            <Pencil />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </RowMenu>
      </div>
      <ProjectProgress label={name} progress={progress} />
      <p className="text-xs text-muted-foreground tabular-nums">
        <time dateTime={dueOn}>{formatDay(dueOn)}</time> · {countOf(progress, "issue")}
      </p>
    </li>
  );
}
