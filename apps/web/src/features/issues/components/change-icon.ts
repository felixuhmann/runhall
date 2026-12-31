import {
  Box,
  Building2,
  ChartNoAxesColumnIncreasing,
  CircleDot,
  Handshake,
  Tag,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Changed } from "@/features/issues/model/changes";

export const changeIcon: Record<Changed, LucideIcon> = {
  status: CircleDot,
  priority: ChartNoAxesColumnIncreasing,
  assignee: UserRound,
  label: Tag,
  project: Box,
  deal: Handshake,
  customer: Building2,
};
