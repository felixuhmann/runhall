import type { Company, Contact, Deal } from "@company/shared";
import {
  ArrowRight,
  Building2,
  CalendarClock,
  Coins,
  Globe,
  Link2,
  Mail,
  MessageSquareOff,
  Pencil,
  Phone,
  Plus,
  Star,
  Tag,
  Trash2,
  Undo2,
  UserMinus,
  UserRound,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Activity } from "@/components/activity";
import { RelationshipIcon } from "@/components/sales/icons";
import { useShell } from "@/hooks/use-shell";
import { describeCompanyActivity, describeContactActivity } from "@/lib/customers";
import { describeDealActivity } from "@/lib/deals";

const common = {
  created: Plus,
  name: Pencil,
  owner: UserRound,
  owner_left: UserMinus,
  field: Pencil,
  trashed: Trash2,
  restored: Undo2,
};
const ofCompany = { ...common, website: Globe, about: Pencil, mainContact: Star, label: Tag };
const ofContact = {
  ...common,
  role: Pencil,
  company: Building2,
  phone: Phone,
  link: Link2,
  email: Mail,
  doNotContact: MessageSquareOff,
};
const ofDeal = {
  ...common,
  description: Pencil,
  company: Building2,
  stage: ArrowRight,
  once: Coins,
  monthly: Coins,
  closesOn: CalendarClock,
  source: Users,
  sentBy: UserRound,
  mainContact: Star,
  contact: UserRound,
  label: Tag,
};
const LineIcon = ({ icon: Icon }: { icon: LucideIcon }) => (
  <Icon aria-hidden className="size-4 shrink-0" />
);

export const CompanyActivity = ({ company }: { company: Company }) => (
  <Activity
    lines={company.activity}
    icon={(line) =>
      line.kind === "relationship" ? (
        <RelationshipIcon relationship={line.to} />
      ) : (
        <LineIcon icon={ofCompany[line.kind]} />
      )
    }
    describe={describeCompanyActivity}
  />
);

export const ContactActivity = ({ contact }: { contact: Contact }) => (
  <Activity
    lines={contact.activity}
    icon={(line) => <LineIcon icon={ofContact[line.kind]} />}
    describe={describeContactActivity}
  />
);

export function DealActivity({ deal }: { deal: Deal }) {
  const { currency } = useShell().workspace;
  return (
    <Activity
      lines={deal.activity}
      icon={(line) => <LineIcon icon={ofDeal[line.kind]} />}
      describe={(line) => describeDealActivity(line, currency)}
    />
  );
}
