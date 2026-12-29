import { NO_COMPANY, NO_OWNER, relationshipName } from "@company/shared";
import type { CompanySummary, ContactSummary } from "@company/shared";
import { MessageSquareOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { AssigneeIcon } from "@/components/issues/icons";
import { LabelChips } from "@/components/issues/labels";
import { RelationshipIcon, customerIcon } from "@/components/sales/icons";
import { Outside } from "@/components/sales/text-property";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useShell } from "@/hooks/use-shell";
import { customerPath } from "@/lib/customers";

export const DoNotContactBadge = () => (
  <Badge variant="destructive">
    <MessageSquareOff aria-hidden />
    Do not contact
  </Badge>
);

const countContacts = (count: number) => `${count} ${count === 1 ? "contact" : "contacts"}`;

/** What finds no column stands below the name. */
export const CompanyTable = ({ rows }: { rows: Array<CompanySummary> }) => (
  <div className="@container">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-full">Name</TableHead>
          <TableHead>Relationship</TableHead>
          <TableHead className="hidden @2xl:table-cell">Main contact</TableHead>
          <TableHead className="hidden text-right @4xl:table-cell">Contacts</TableHead>
          <TableHead className="hidden @4xl:table-cell">Labels</TableHead>
          <TableHead className="hidden @2xl:table-cell">Owner</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((company) => (
          <CompanyRow key={company.id} company={company} />
        ))}
      </TableBody>
    </Table>
  </div>
);

function CompanyRow({ company }: { company: CompanySummary }) {
  const { about, domain, relationship, mainContact, contactCount, labels, owner } = company;
  const below = [
    owner?.name ?? NO_OWNER,
    mainContact?.name ?? countContacts(contactCount),
    ...labels.map(({ name }) => name),
  ];
  return (
    <TableRow>
      <NameCell
        to={{ kind: "company", id: company.id }}
        icon={customerIcon.company}
        name={company.name}
        note={[domain, about].flatMap((part) => part ?? []).join(" · ")}
      >
        <Below>{below.join(" · ")}</Below>
      </NameCell>
      <TableCell>
        <span title={relationshipName[relationship]} className="flex items-center gap-2">
          <RelationshipIcon relationship={relationship} />
          <span className="sr-only @lg:not-sr-only @lg:whitespace-nowrap">
            {relationshipName[relationship]}
          </span>
        </span>
      </TableCell>
      <TableCell className="hidden @2xl:table-cell">
        {mainContact ? <CustomerLink kind="contact" {...mainContact} /> : "–"}
      </TableCell>
      <TableCell className="hidden text-right @4xl:table-cell">
        <span className="text-muted-foreground tabular-nums">{contactCount}</span>
      </TableCell>
      <TableCell className="hidden @4xl:table-cell">
        <span className="flex gap-1">
          <LabelChips names={labels.map(({ name }) => name)} most={2} />
        </span>
      </TableCell>
      <OwnerCell owner={owner} />
    </TableRow>
  );
}

/** What finds no column stands below the name. */
export const ContactTable = ({ rows }: { rows: Array<ContactSummary> }) => (
  <div className="@container">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-full">Name</TableHead>
          <TableHead className="hidden @lg:table-cell">Company</TableHead>
          <TableHead className="hidden @2xl:table-cell">Email</TableHead>
          <TableHead className="hidden @2xl:table-cell">Owner</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((contact) => (
          <ContactRow key={contact.id} contact={contact} />
        ))}
      </TableBody>
    </Table>
  </div>
);

function ContactRow({ contact }: { contact: ContactSummary }) {
  const { role, company, emails, doNotContact, owner } = contact;
  const [email] = emails;
  const below = [company?.name ?? NO_COMPANY, ...(email ? [email] : []), owner?.name ?? NO_OWNER];
  return (
    <TableRow>
      <NameCell
        to={{ kind: "contact", id: contact.id }}
        icon={customerIcon.contact}
        name={contact.name}
        note={role ?? ""}
      >
        {doNotContact ? (
          <div className="pt-1 pl-7">
            <DoNotContactBadge />
          </div>
        ) : null}
        <Below>{below.join(" · ")}</Below>
      </NameCell>
      <TableCell className="hidden @lg:table-cell">
        {company ? <CustomerLink kind="company" {...company} /> : "–"}
      </TableCell>
      <TableCell className="hidden @2xl:table-cell">
        <span className="flex w-max max-w-56 whitespace-normal">
          {email === undefined ? (
            "–"
          ) : doNotContact ? (
            <span className="truncate">{email}</span>
          ) : (
            <Outside href={`mailto:${email}`}>{email}</Outside>
          )}
        </span>
      </TableCell>
      <OwnerCell owner={owner} />
    </TableRow>
  );
}

function NameCell({
  to,
  icon: Icon,
  name,
  note,
  children,
}: {
  to: Parameters<typeof customerPath>[1];
  icon: LucideIcon;
  name: string;
  note: string;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <TableCell className="w-full max-w-0">
      <Link
        to={customerPath(workspace.id, to)}
        title={name}
        className="flex min-w-0 items-center gap-3 rounded-md py-1 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{name}</span>
      </Link>
      {note ? (
        <p title={note} className="truncate pl-7 text-xs text-muted-foreground">
          {note}
        </p>
      ) : null}
      {children}
    </TableCell>
  );
}

const Below = ({ children }: { children: string }) => (
  <p className="pl-7 text-xs wrap-anywhere whitespace-normal text-muted-foreground @2xl:hidden">
    {children}
  </p>
);

const OwnerCell = ({ owner }: Pick<CompanySummary, "owner">) => (
  <TableCell className="hidden @2xl:table-cell">
    <span className="flex items-center gap-2">
      <AssigneeIcon name={owner?.name} />
      <span title={owner?.name} className="max-w-32 truncate">
        {owner?.name ?? NO_OWNER}
      </span>
    </span>
  </TableCell>
);

export function CustomerLink({
  name,
  ...to
}: Parameters<typeof customerPath>[1] & { name: string }) {
  const { workspace } = useShell();
  return (
    <Link
      to={customerPath(workspace.id, to)}
      title={name}
      className="block max-w-40 truncate rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {name}
    </Link>
  );
}
