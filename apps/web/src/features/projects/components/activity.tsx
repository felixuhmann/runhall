import type { Objective, Project, ProjectActivity as Line } from "@company/shared";
import {
  Building2,
  Calendar,
  Flag,
  Handshake,
  Pencil,
  Plus,
  Trash2,
  Undo2,
  UserMinus,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Activity } from "@/features/comments/parts/activity";
import { ProjectStatusIcon } from "@/features/projects/parts/project-status";
import { describeProjectActivity } from "@/features/projects/model/projects";

const icons: Record<Exclude<Line["kind"], "status">, LucideIcon> = {
  created: Plus,
  name: Pencil,
  summary: Pencil,
  lead: UserRound,
  lead_left: UserMinus,
  start: Calendar,
  customer: Building2,
  deal: Handshake,
  target: Flag,
  trashed: Trash2,
  restored: Undo2,
};

function LineIcon({ line }: { line: Line }) {
  if (line.kind === "status") {
    return <ProjectStatusIcon status={line.to} />;
  }
  const Icon = icons[line.kind];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

export const ProjectActivity = ({
  project: { kind, activity },
}: {
  project: Project | Objective;
}) => (
  <Activity
    lines={activity}
    icon={(line) => <LineIcon line={line} />}
    describe={(line) => describeProjectActivity(line, kind)}
  />
);
