import { NO_OWNER, relationshipName } from "@company/shared";
import type { CompanySummary } from "@company/shared";
import { NameCell } from "@/components/common/name-cell";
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
import { RelationshipIcon, customerIcon } from "@/features/customers/parts/icons";
import { LabelChips } from "@/features/labels/parts/label-chips";
import {
  FieldCells,
  FieldHeads,
  FieldText,
  FieldsBelow,
} from "@/features/sales-fields/parts/fields";
import { useShell, useToday } from "@/hooks/use-shell";
import type { CustomerTableProps } from "./customer-cells.tsx";
import { Below, OwnerCell, LastContactCell } from "./customer-cells.tsx";

const countContacts = (count: number) => `${count} ${count === 1 ? "contact" : "contacts"}`;

/** What finds no column stands below the name. */
export const CompanyTable = ({ rows, fields }: CustomerTableProps<CompanySummary>) => (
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
}: Pick<CustomerTableProps<never>, "fields"> & { company: CompanySummary }) {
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
