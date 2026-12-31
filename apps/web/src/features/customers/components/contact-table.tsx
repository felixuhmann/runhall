import { NO_COMPANY, NO_OWNER } from "@company/shared";
import type { ContactSummary } from "@company/shared";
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
import { customerIcon } from "@/features/customers/parts/icons";
import {
  FieldCells,
  FieldHeads,
  FieldText,
  FieldsBelow,
} from "@/features/sales-fields/parts/fields";
import { useShell, useToday } from "@/hooks/use-shell";
import type { CustomerTableProps } from "./customer-cells.tsx";
import { Below, OwnerCell, LastContactCell } from "./customer-cells.tsx";

/** What finds no column stands below the name. */
export const ContactTable = ({ rows, fields }: CustomerTableProps<ContactSummary>) => (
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
}: Pick<CustomerTableProps<never>, "fields"> & { contact: ContactSummary }) {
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
          {email === undefined ? "–" : <Address email={email} isPlain={doNotContact} />}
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

/** Nobody writes to someone who does not want it, so theirs is no link. */
const Address = ({ email, isPlain }: { email: string; isPlain: boolean }) =>
  isPlain ? (
    <span className="truncate">{email}</span>
  ) : (
    <Outside href={`mailto:${email}`}>{email}</Outside>
  );
