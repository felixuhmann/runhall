import { can } from "@company/shared";
import type { OwnUsage, Spending as SpendingData, SpendingInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert, Wallet } from "lucide-react";
import { parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import { useState } from "react";
import { Loaded, Loading } from "@/components/common/feedback";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { TableSection } from "@/components/common/table-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PersonAvatar } from "@/features/people/parts/names";
import { PlanUsageView } from "@/features/usage/components/plan-usage";
import {
  BudgetLeft,
  isUsedUp,
  leftOf,
  MonthSelect,
  UsageSplits,
  UsageSummary,
  UsageTable,
} from "@/features/usage/components/usage-report";
import { formatMonth, parseAsWhose, readWhose, writeWhose } from "@/features/usage/model/spending";
import { PersonBudgetDialog } from "@/features/usage/parts/budget-dialog";
import { useShell } from "@/hooks/use-shell";
import { pauseText } from "@/lib/messages";
import { ownUsageQuery, spendingQuery } from "@/lib/queries";

type Whose = SpendingInput["whose"];
const tabs = ["company", "plans"] as const;

/** What everyone uses, for the owner and admins. */
export function Spending() {
  const { workspace } = useShell();
  return can(workspace.role, "spending.read") ? <WorkspaceSpending /> : <UnknownScreen />;
}

function WorkspaceSpending() {
  const { workspace } = useShell();
  const [month, setMonth] = useQueryState("month", parseAsString);
  const [whose, setWhose] = useQueryState(
    "of",
    parseAsWhose.withDefault({ kind: "everyone" } satisfies Whose),
  );
  const query = useQuery(spendingQuery(workspace.id, { month, whose }));
  return (
    <Screen title="Spending" workspace={workspace.name}>
      <Loaded query={query}>
        {(spending) => (
          <>
            <div className="flex flex-wrap gap-2">
              <MonthSelect
                months={spending.report.months}
                month={month}
                onChange={(next) => void setMonth(next)}
              />
              <WhoseSelect
                spending={spending}
                whose={whose}
                onChange={(next) => void setWhose(next)}
              />
            </div>
            {query.isPlaceholderData ? (
              <Loading />
            ) : (
              <>
                <UsageSummary report={spending.report} />
                <ProviderBudgets spending={spending} />
                <PeopleTable spending={spending} whose={whose} />
                {whose.kind === "everyone" ? <RolesTable spending={spending} /> : null}
                <UsageSplits report={spending.report} />
              </>
            )}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function WhoseSelect({
  spending: { people, roles },
  whose,
  onChange,
}: {
  spending: SpendingData;
  whose: Whose;
  onChange: (whose: Whose | null) => void;
}) {
  const everyone = { value: "everyone", label: "Everyone" };
  const groups = [
    { label: "People", kind: "person", entries: people },
    { label: "Roles", kind: "role", entries: roles },
  ] as const;
  const choices = groups.map(({ label, kind, entries }) => ({
    label,
    items: entries
      .map(({ id, name }) => ({ value: writeWhose({ kind, id }), label: name }))
      .toSorted((one, other) => one.label.localeCompare(other.label)),
  }));
  return (
    <Select
      items={[everyone, ...choices.flatMap(({ items }) => items)]}
      value={writeWhose(whose)}
      onValueChange={(value) => {
        onChange(readWhose(value ?? "everyone"));
      }}
    >
      <SelectTrigger aria-label="Person or role" className="max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectItem value={everyone.value}>{everyone.label}</SelectItem>
        {choices.map(({ label, items }) =>
          items.length > 0 ? (
            <SelectGroup key={label}>
              <SelectLabel>{label}</SelectLabel>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  <span className="wrap-anywhere whitespace-normal">{item.label}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null,
        )}
      </SelectContent>
    </Select>
  );
}

function ProviderBudgets({ spending: { budgets, report } }: { spending: SpendingData }) {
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

function PeopleTable({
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
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Set budget of ${member.name}`}
        onClick={() => {
          setIsOpen(true);
        }}
      >
        <Wallet aria-hidden />
      </Button>
      <PersonBudgetDialog isOpen={isOpen} onOpenChange={setIsOpen} member={member} />
    </>
  );
}

function RolesTable({ spending: { roles, withoutRole, report } }: { spending: SpendingData }) {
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

/** What the person who looks uses, for everyone: what the company pays for, and their own plans. */
export function YourUsage() {
  const { workspace } = useShell();
  const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(tabs).withDefault("company"));
  return (
    <Screen title="Your usage" workspace={workspace.name}>
      <Tabs
        value={tab}
        onValueChange={(next: (typeof tabs)[number]) => {
          void setTab(next);
        }}
      >
        <TabsList>
          <TabsTrigger value="company">Company</TabsTrigger>
          <TabsTrigger value="plans">Your plans</TabsTrigger>
        </TabsList>
        <TabsContent value="company" className="mt-4">
          <div className="grid grid-cols-1 gap-6">
            <CompanyUsage />
          </div>
        </TabsContent>
        <TabsContent value="plans" className="mt-4">
          <div className="grid grid-cols-1 gap-6">
            <PlanUsageView workspaceId={workspace.id} />
          </div>
        </TabsContent>
      </Tabs>
    </Screen>
  );
}

function CompanyUsage() {
  const { workspace } = useShell();
  const [month, setMonth] = useQueryState("month", parseAsString);
  const query = useQuery(ownUsageQuery(workspace.id, month));
  return (
    <Loaded query={query}>
      {({ report, week, usedUp }) => (
        <>
          <OwnBudget week={week} />
          {usedUp.map((provider) => (
            <Alert key={provider} role="note">
              <TriangleAlert />
              <AlertDescription className="wrap-anywhere">
                {pauseText({ kind: "budget_used_up", provider })} Work with its models pauses.
              </AlertDescription>
            </Alert>
          ))}
          <div className="flex">
            <MonthSelect
              months={report.months}
              month={month}
              onChange={(next) => void setMonth(next)}
            />
          </div>
          {query.isPlaceholderData ? (
            <Loading />
          ) : (
            <>
              <UsageSummary report={report} />
              <UsageSplits report={report} />
            </>
          )}
        </>
      )}
    </Loaded>
  );
}

function OwnBudget({ week }: Pick<OwnUsage, "week">) {
  return (
    <Item variant="muted">
      <ItemMedia variant="icon">
        <Wallet aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>Your weekly budget</ItemTitle>
        <p className="text-sm text-muted-foreground">
          {week
            ? `${leftOf(week)} left this week. It starts again on Monday, 00:00 UTC.`
            : "No limit"}
          {week && isUsedUp(week)
            ? " Your work pauses until then, unless the owner or an admin raises it."
            : null}
        </p>
      </ItemContent>
      {week && isUsedUp(week) ? (
        <ItemActions>
          <Badge variant="destructive">Used up</Badge>
        </ItemActions>
      ) : null}
    </Item>
  );
}
