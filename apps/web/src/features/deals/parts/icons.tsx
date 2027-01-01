import type { DealSource, DealStage, DealState, IssueStatus } from "@company/shared";
import {
  Ban,
  CircleDashed,
  Ellipsis,
  Handshake,
  Inbox,
  Repeat,
  Send,
  Ticket,
  Trophy,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { StatusIcon } from "@/features/issues/parts/icons";

const sources: Record<DealSource, LucideIcon> = {
  referral: Users,
  existing_customer: Repeat,
  inbound: Inbox,
  outreach: Send,
  event: Ticket,
  other: Ellipsis,
};
export function SourceIcon({ source }: { source: DealSource | null }) {
  const Icon = source ? sources[source] : CircleDashed;
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

export const stateIcon: Record<DealState, LucideIcon> = { open: Handshake, won: Trophy, lost: Ban };
export function StateIcon({ state }: { state: DealState }) {
  const Icon = stateIcon[state];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

/** The further to the right a stage is, the fuller its ring. */
function ringOf(index: number, count: number): IssueStatus {
  if (index <= 0) {
    return "backlog";
  }
  if (index === count - 1) {
    return "in_review";
  }
  return index === 1 ? "todo" : "in_progress";
}
export const StageIcon = ({ stages, id }: { stages: Array<DealStage>; id: string }) => (
  <StatusIcon
    status={ringOf(
      stages.findIndex((stage) => stage.id === id),
      stages.length,
    )}
  />
);
