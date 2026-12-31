import { TRASH_DAYS } from "@company/shared";
import type { Objective, Project, ProjectKind } from "@company/shared";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { CopyLink } from "@/components/common/copy-link";
import { IconButton } from "@/components/common/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTrashProject } from "@/features/projects/api/mutations";
import { areaOf, projectPath } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

const stays: Record<ProjectKind, string> = {
  project: "Its issues stay, without a project. Its home page stays in the company brain.",
  objective: "Its projects stay. Its home page stays in the company brain.",
};

export function ProjectActions({ project: { kind, id, name } }: { project: Project | Objective }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isTrashing, setIsTrashing] = useState(false);
  const trash = useTrashProject(workspace.id, kind, id);
  return (
    <>
      <CopyLink path={projectPath(workspace.id, { kind, id })} />
      <DropdownMenu>
        <DropdownMenuTrigger render={<IconButton label="More actions" />}>
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              setIsTrashing(true);
            }}
          >
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Confirm
        isOpen={isTrashing}
        onOpenChange={setIsTrashing}
        icon={Trash2}
        title={`Move ${name} to Trash?`}
        body={`${stays[kind]} You can restore the ${kind} for ${TRASH_DAYS} days.`}
        action="Move to Trash"
        mutation={trash}
        onDone={() => {
          toast.success(`${name} is in Trash.`);
          void navigate(areaOf(workspace.id, kind).to, { replace: true });
        }}
      />
    </>
  );
}
