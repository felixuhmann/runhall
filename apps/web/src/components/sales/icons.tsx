import type { CustomerKind, Relationship } from "@company/shared";
import {
  Building2,
  Circle,
  CircleDashed,
  CircleUserRound,
  Handshake,
  Star,
  StarOff,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const customerIcon: Record<CustomerKind, LucideIcon> = {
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
