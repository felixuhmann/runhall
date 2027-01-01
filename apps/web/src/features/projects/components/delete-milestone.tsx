import type { MilestoneInput, Project } from "@company/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Confirm } from "@/components/common/confirm";
import { useDeleteMilestone } from "@/features/projects/api/mutations";
import { milestoneIn } from "@/features/projects/model/milestones";
import type { OpenMilestone } from "@/features/projects/model/milestones";
import { useShell } from "@/hooks/use-shell";
import { formatDay } from "@/lib/format/time";

export function DeleteMilestone({
  project,
  milestone: { id, start },
  onClose,
}: {
  project: Project;
  milestone: OpenMilestone<MilestoneInput>;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const [seen, setSeen] = useState(start);
  const remove = useDeleteMilestone(workspace.id, project.id, id, seen, (now) => {
    // The next try deletes what the title says now.
    setSeen(milestoneIn(now, id) ?? seen);
  });
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={Trash2}
      title={`Delete the milestone ${seen.name}?`}
      body={`Its day is ${formatDay(seen.dueOn, true)}. Its issues stay in the project, without a milestone.`}
      action="Delete milestone"
      mutation={remove}
      onDone={onClose}
    />
  );
}
