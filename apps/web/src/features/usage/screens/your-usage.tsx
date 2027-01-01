import type { OwnUsage } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert, Wallet } from "lucide-react";
import { parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import { Loaded, Loading } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { pauseText } from "@/features/chat/model/pauses";
import { ownUsageQuery } from "@/features/usage/api/queries";
import { PlanUsageView } from "@/features/usage/components/plan-usage";
import { MonthSelect, UsageSplits, UsageSummary } from "@/features/usage/components/usage-report";
import { isUsedUp, leftOf } from "@/features/usage/model/spending";
import { useShell } from "@/hooks/use-shell";

const tabs = ["company", "plans"] as const;

/** What the person who looks uses, for everyone: what the company pays for, and their own plans. */
export function YourUsage() {
  const { workspace } = useShell();
  const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(tabs).withDefault("company"));
  return (
    <Screen title="Your usage">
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
