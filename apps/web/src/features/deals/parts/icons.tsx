import type {
  DealSource,
  DealStage,
  DealState,
  FieldType,
  IssueStatus,
  Relationship,
  SalesKind,
} from "@company/shared";
import {
  Ban,
  Building2,
  Calendar,
  Circle,
  CircleDashed,
  CircleUserRound,
  Ellipsis,
  Handshake,
  Hash,
  Inbox,
  List,
  Repeat,
  Send,
  Star,
  StarOff,
  Ticket,
  Trophy,
  Type,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { StatusIcon } from "@/features/issues/parts/icons";

export const customerIcon: Record<SalesKind, LucideIcon> = {
  deal: Handshake,
  company: Building2,
  contact: CircleUserRound,
};

const icons: Record<Relationship, LucideIcon> = {
  prospect: CircleDashed,
  customer: Star,
  former_customer: StarOff,
  partner: Handshake,
  other: Circle,
};
export function RelationshipIcon({ relationship }: { relationship: Relationship }) {
  const Icon = icons[relationship];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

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

const fieldTypes: Record<FieldType, LucideIcon> = {
  text: Type,
  number: Hash,
  date: Calendar,
  choice: List,
};
export function FieldIcon({ type }: { type: FieldType }) {
  const Icon = fieldTypes[type];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

export const stateIcon: Record<DealState, LucideIcon> = { open: Handshake, won: Trophy, lost: Ban };
export function StateIcon({ state }: { state: DealState }) {
  const Icon = stateIcon[state];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

/** The further to the right a stage is, the fuller its ring. */
export function StageIcon({ stages, id }: { stages: Array<DealStage>; id: string }) {
  const index = stages.findIndex((stage) => stage.id === id);
  const status: IssueStatus =
    index <= 0
      ? "backlog"
      : index === stages.length - 1
        ? "in_review"
        : index === 1
          ? "todo"
          : "in_progress";
  return <StatusIcon status={status} />;
}
