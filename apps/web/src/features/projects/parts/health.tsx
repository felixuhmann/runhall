import { NO_UPDATE, healthName } from "@company/shared";
import type { WorkHealth } from "@company/shared";
import { CircleCheck, CircleDashed, OctagonAlert, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

export const healthIcon: Record<WorkHealth, ReactNode> = {
  on_track: <CircleCheck aria-hidden className="text-done" />,
  at_risk: <TriangleAlert aria-hidden className="text-in-progress" />,
  off_track: <OctagonAlert aria-hidden className="text-destructive" />,
};

export const Health = ({ health }: { health: WorkHealth | undefined }) => (
  <Badge variant="secondary">
    {health ? healthIcon[health] : <CircleDashed aria-hidden />}
    {health ? healthName[health] : NO_UPDATE}
  </Badge>
);
