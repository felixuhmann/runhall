import type { Company, CompanyLine, Contact, Deal, DealLine, SalesRef } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Ban,
  Box,
  Building2,
  Calendar,
  CalendarClock,
  Coins,
  Globe,
  Link2,
  Mail,
  Merge,
  MessageSquareOff,
  Pencil,
  Phone,
  Plus,
  Repeat,
  RotateCcw,
  Star,
  Tag,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  UserMinus,
  UserRound,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChangeLine } from "@/features/comments/parts/activity";
import { companyQuery } from "@/features/customers/api/queries";
import { customerPath } from "@/features/customers/model/address";
import {
  describeCompanyActivity,
  describeContactActivity,
} from "@/features/customers/model/wording";
import { RelationshipIcon } from "@/features/customers/parts/icons";
import { dealQuery } from "@/features/deals/api/queries";
import { describeDealActivity } from "@/features/deals/model/wording";
import { AuthorFace, ThreadLink } from "@/features/people/parts/author";
import { projectPath } from "@/features/projects/model/address";
import { Health } from "@/features/projects/parts/health";
import { Logged } from "@/features/sales-activity/components/logged";
import { Lines, Written, WrittenActivity } from "@/features/sales-activity/components/written";
import type { Writing } from "@/features/sales-activity/components/written";
import { useShell } from "@/hooks/use-shell";
import { formatAgo, formatInstant } from "@/lib/format/time";

const common = {
  created: Plus,
  imported: Upload,
  name: Pencil,
  owner: UserRound,
  owner_left: UserMinus,
  field: Pencil,
  trashed: Trash2,
  restored: Undo2,
};
const ofCompany = {
  ...common,
  website: Globe,
  about: Pencil,
  mainContact: Star,
  label: Tag,
  merged: Merge,
};
const ofContact = {
  ...common,
  role: Pencil,
  company: Building2,
  phone: Phone,
  link: Link2,
  email: Mail,
  doNotContact: MessageSquareOff,
  merged: Merge,
};
const ofDeal = {
  ...common,
  description: Pencil,
  company: Building2,
  stage: ArrowRight,
  once: Coins,
  monthly: Coins,
  closesOn: CalendarClock,
  startsOn: Calendar,
  endsOn: Calendar,
  won: Trophy,
  lost: Ban,
  reopened: RotateCcw,
  project: Box,
  renewal: Repeat,
  willRenew: Repeat,
  source: Users,
  sentBy: UserRound,
  mainContact: Star,
  contact: UserRound,
  label: Tag,
};
const LineIcon = ({ icon: Icon }: { icon: LucideIcon }) => (
  <Icon aria-hidden className="size-4 shrink-0" />
);

/** Leads from the activity of one thing to what a line there is about. */
function Where({ about }: { about: SalesRef }) {
  const { workspace } = useShell();
  return (
    <Link
      to={customerPath(workspace.id, about)}
      className="rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {about.name}
    </Link>
  );
}

function DealLineItem({
  line,
  writing,
  where,
}: {
  line: DealLine;
  writing: Writing | null;
  where?: ReactNode;
}) {
  const { currency } = useShell().workspace;
  return line.kind === "comment" || line.kind === "logged" ? (
    <Written line={line} writing={writing} where={where} />
  ) : (
    <ChangeLine line={line} icon={<LineIcon icon={ofDeal[line.kind]} />} where={where}>
      {describeDealActivity(line, currency)}
    </ChangeLine>
  );
}

function CompanyLineItem({ line, writing }: { line: CompanyLine; writing: Writing }) {
  switch (line.kind) {
    case "comment":
    case "logged":
      return <Written line={line} writing={writing} />;
    case "deal":
      return (
        <DealLineItem
          line={line.line}
          writing={null}
          where={<Where about={{ kind: "deal", ...line.deal }} />}
        />
      );
    case "update":
      return <UpdateLine line={line} />;
    default:
      return (
        <ChangeLine
          line={line}
          icon={
            line.kind === "relationship" ? (
              <RelationshipIcon relationship={line.to} />
            ) : (
              <LineIcon icon={ofCompany[line.kind]} />
            )
          }
        >
          {describeCompanyActivity(line)}
        </ChangeLine>
      );
  }
}

/** An update of a project that the company has. */
function UpdateLine({
  line: { by, at, thread, project, health, body },
}: {
  line: Extract<CompanyLine, { kind: "update" }>;
}) {
  const { workspace } = useShell();
  return (
    <article aria-label={`Update by ${by.name}`} className="flex gap-3">
      <span className="flex h-7 w-6 shrink-0 items-center justify-center">
        <AuthorFace by={by} />
      </span>
      <div className="grid min-w-0 flex-1 justify-items-start gap-1">
        <p className="leading-7 wrap-anywhere">
          <span className="font-medium text-foreground">{by.name}</span> wrote an update{" "}
          <time dateTime={at} title={formatInstant(at)}>
            {formatAgo(at)}
          </time>
          {thread ? (
            <>
              {" · "}
              <ThreadLink thread={thread} />
            </>
          ) : null}
          {" · "}
          <Link
            to={`${projectPath(workspace.id, { kind: "project", id: project.id })}/updates`}
            className="rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {project.name}
          </Link>
        </p>
        <Health health={health} />
        <p className="wrap-anywhere whitespace-pre-wrap text-foreground">{body}</p>
      </div>
    </article>
  );
}

export function CompanyActivity({ company }: { company: Company }) {
  const { workspace } = useShell();
  const { dataUpdatedAt } = useQuery(companyQuery(workspace.id, company.id));
  return (
    <WrittenActivity
      about={{ kind: "company", id: company.id }}
      companyId={company.id}
      contacts={[]}
      followed={company}
      loadedAt={dataUpdatedAt}
      lines={company.activity}
    >
      {(line, writing) => <CompanyLineItem line={line} writing={writing} />}
    </WrittenActivity>
  );
}

export function DealActivity({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { dataUpdatedAt } = useQuery(dealQuery(workspace.id, deal.id));
  return (
    <WrittenActivity
      about={{ kind: "deal", id: deal.id }}
      companyId={deal.company.id}
      contacts={deal.mainContact ? [deal.mainContact] : []}
      followed={deal}
      loadedAt={dataUpdatedAt}
      lines={deal.activity}
    >
      {(line, writing) => <DealLineItem line={line} writing={writing} />}
    </WrittenActivity>
  );
}

/** Without a box, because what people write is about a company or a deal. */
export const ContactActivity = ({ contact }: { contact: Contact }) => (
  <section aria-label="Activity" className="grid content-start gap-4 border-t pt-6">
    <h2 className="font-semibold">Activity</h2>
    <Lines lines={contact.activity}>
      {(line) =>
        line.kind === "logged" ? (
          <Logged line={line} writing={null} where={<Where about={line.about} />} />
        ) : (
          <ChangeLine line={line} icon={<LineIcon icon={ofContact[line.kind]} />}>
            {describeContactActivity(line)}
          </ChangeLine>
        )
      }
    </Lines>
  </section>
);
