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
import { Activity, LineIcon } from "@/features/comments/parts/activity";
import { describeProjectActivity } from "@/features/projects/model/wording";
import { ProjectStatusIcon } from "@/features/projects/parts/project-status";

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

function EventIcon({ line }: { line: Line }) {
  if (line.kind === "status") {
    return <ProjectStatusIcon status={line.to} />;
  }
  return <LineIcon icon={icons[line.kind]} />;
}

export const ProjectActivity = ({
  project: { kind, activity },
}: {
  project: Project | Objective;
}) => (
  <Activity
    lines={activity}
    icon={(line) => <EventIcon line={line} />}
    describe={(line) => describeProjectActivity(line, kind)}
  />
);
