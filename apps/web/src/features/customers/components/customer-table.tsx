import { NO_COMPANY, NO_OWNER, relationshipName } from "@company/shared";
import type { CompanySummary, ContactSummary, LastContact, SalesField } from "@company/shared";
import { NameCell } from "@/components/common/name-cell";
import { Outside } from "@/components/common/text-property";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { customerPath } from "@/features/customers/model/address";
import { describeLastContact } from "@/features/customers/model/wording";
import { CustomerLink } from "@/features/customers/parts/customer-link";
import { DoNotContactBadge } from "@/features/customers/parts/do-not-contact";
import { RelationshipIcon, customerIcon } from "@/features/customers/parts/icons";
import { LabelChips } from "@/features/labels/parts/label-chips";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import {
  FieldCells,
  FieldHeads,
  FieldText,
  FieldsBelow,
} from "@/features/sales-fields/parts/fields";
import { useShell, useToday } from "@/hooks/use-shell";

const countContacts = (count: number) => `${count} ${count === 1 ? "contact" : "contacts"}`;

interface Props<Row> {
  rows: Array<Row>;
  /** Those that the table shows. */
  fields: Array<SalesField>;
}

/** What finds no column stands below the name. */
export const CompanyTable = ({ rows, fields }: Props<CompanySummary>) => (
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
          <TableHead className="hidden @2xl:table-cell">Last contact</TableHead>
          <FieldHeads fields={fields} />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((company) => (
          <CompanyRow key={company.id} company={company} fields={fields} />
        ))}
      </TableBody>
    </Table>
  </div>
);

function CompanyRow({
  company,
  fields,
}: Pick<Props<never>, "fields"> & { company: CompanySummary }) {
  const { workspace } = useShell();
  const today = useToday();
  const { about, domain, relationship, mainContact, contactCount, labels, owner, lastContact } =
    company;
  const below = [
    owner?.name ?? NO_OWNER,
    mainContact?.name ?? countContacts(contactCount),
    ...labels.map(({ name }) => name),
    ...(lastContact ? [describeLastContact(lastContact, today)] : []),
  ];
  return (
    <TableRow>
      <NameCell
        to={customerPath(workspace.id, { kind: "company", id: company.id })}
        icon={customerIcon.company}
        name={company.name}
        note={[domain, about].flatMap((part) => part ?? []).join(" · ")}
      >
        <Below>{below.join(" · ")}</Below>
        <FieldsBelow fields={fields} values={company.fields} className="pl-7" />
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
      <LastContactCell last={lastContact} />
      <FieldCells fields={fields}>
        {(field) => <FieldText field={field} values={company.fields} />}
      </FieldCells>
    </TableRow>
  );
}

/** What finds no column stands below the name. */
export const ContactTable = ({ rows, fields }: Props<ContactSummary>) => (
  <div className="@container">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-full">Name</TableHead>
          <TableHead className="hidden @lg:table-cell">Company</TableHead>
          <TableHead className="hidden @2xl:table-cell">Email</TableHead>
          <TableHead className="hidden @2xl:table-cell">Owner</TableHead>
          <TableHead className="hidden @2xl:table-cell">Last contact</TableHead>
          <FieldHeads fields={fields} />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((contact) => (
          <ContactRow key={contact.id} contact={contact} fields={fields} />
        ))}
      </TableBody>
    </Table>
  </div>
);

function ContactRow({
  contact,
  fields,
}: Pick<Props<never>, "fields"> & { contact: ContactSummary }) {
  const { workspace } = useShell();
  const today = useToday();
  const { role, company, emails, doNotContact, owner, lastContact } = contact;
  const [email] = emails;
  const below = [
    company?.name ?? NO_COMPANY,
    ...(email ? [email] : []),
    owner?.name ?? NO_OWNER,
    ...(lastContact ? [describeLastContact(lastContact, today)] : []),
  ];
  return (
    <TableRow>
      <NameCell
        to={customerPath(workspace.id, { kind: "contact", id: contact.id })}
        icon={customerIcon.contact}
        name={contact.name}
        note={role}
      >
        {doNotContact ? (
          <div className="pt-1 pl-7">
            <DoNotContactBadge />
          </div>
        ) : null}
        <Below>{below.join(" · ")}</Below>
        <FieldsBelow fields={fields} values={contact.fields} className="pl-7" />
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
      <LastContactCell last={lastContact} />
      <FieldCells fields={fields}>
        {(field) => <FieldText field={field} values={contact.fields} />}
      </FieldCells>
    </TableRow>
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

const LastContactCell = ({ last }: { last: LastContact | null }) => {
  const today = useToday();
  return (
    <TableCell className="hidden @2xl:table-cell">
      <span className="whitespace-nowrap text-muted-foreground">
        {last ? describeLastContact(last, today) : "–"}
      </span>
    </TableCell>
  );
};
