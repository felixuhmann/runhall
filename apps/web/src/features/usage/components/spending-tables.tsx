import type { Spending as SpendingData } from "@company/shared";
import { Wallet } from "lucide-react";
import { useState } from "react";
import { IconButton } from "@/components/common/icon-button";
import { TableSection } from "@/components/common/table-section";
import { Badge } from "@/components/ui/badge";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PersonAvatar } from "@/features/people/parts/names";
import { BudgetLeft, UsageTable } from "@/features/usage/components/usage-report";
import { formatMonth } from "@/features/usage/model/spending";
import type { Whose } from "@/features/usage/model/spending";
import { PersonBudgetDialog } from "@/features/usage/parts/budget-dialog";

export function ProviderBudgets({ spending: { budgets, report } }: { spending: SpendingData }) {
  const now = formatMonth(report.months.at(-1)?.month ?? report.month);
  return budgets.length > 0 ? (
    <TableSection
      title="Budgets of providers"
      note={`For ${now}, with what everyone used. The owner sets them in Models.`}
    >
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Budget this month</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {budgets.map(({ id, name, month }) => (
          <TableRow key={id}>
            <TableCell className="wrap-anywhere whitespace-normal">{name}</TableCell>
            <TableCell>
              <BudgetLeft budget={month} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </TableSection>
  ) : null;
}

export function PeopleTable({
  spending: { people, roles, report },
  whose,
}: {
  spending: SpendingData;
  whose: Whose;
}) {
  const holders = whose.kind === "role" ? roles.find(({ id }) => id === whose.id)?.memberIds : [];
  const shown = people.filter(
    ({ id }) =>
      whose.kind === "everyone" ||
      (whose.kind === "person" ? id === whose.id : holders?.includes(id)),
  );
  const month = formatMonth(report.month);
  return (
    <UsageTable
      title="People"
      month={month}
      note={`Cost and tokens are for ${month}. Budgets are for this week, which began on Monday, 00:00 UTC.`}
      more="Budget this week"
      rows={shown.map(({ id, name, isMember, usage, week }) => ({
        key: id,
        name: (
          <>
            <PersonAvatar name={name} />
            {name}
            {isMember ? (
              <SetBudget member={{ userId: id, name }} />
            ) : (
              <Badge variant="secondary">Left</Badge>
            )}
          </>
        ),
        usage,
        more: isMember ? <BudgetLeft budget={week} /> : null,
      }))}
    />
  );
}

function SetBudget({ member }: { member: { userId: string; name: string } }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <IconButton
        label={`Set budget of ${member.name}`}
        onClick={() => {
          setIsOpen(true);
        }}
      >
        <Wallet aria-hidden />
      </IconButton>
      <PersonBudgetDialog isOpen={isOpen} onOpenChange={setIsOpen} member={member} />
    </>
  );
}

export function RolesTable({
  spending: { roles, withoutRole, report },
}: {
  spending: SpendingData;
}) {
  return roles.length > 0 ? (
    <UsageTable
      title="Roles"
      month={formatMonth(report.month)}
      note="Someone with several roles counts in each of them, so these can add up to more than the total. Roles are those that people have today."
      rows={[
        ...roles.map(({ id, name, usage }) => ({ key: id, name, usage })),
        { key: "none", name: "No role", usage: withoutRole },
      ]}
    />
  ) : null;
}
