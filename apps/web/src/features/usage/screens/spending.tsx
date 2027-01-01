import { can } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { parseAsString, useQueryState } from "nuqs";
import { Loaded, Loading } from "@/components/common/feedback";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { spendingQuery } from "@/features/usage/api/queries";
import {
  PeopleTable,
  ProviderBudgets,
  RolesTable,
} from "@/features/usage/components/spending-tables";
import { MonthSelect, UsageSplits, UsageSummary } from "@/features/usage/components/usage-report";
import { WhoseSelect } from "@/features/usage/components/whose-select";
import { parseAsWhose } from "@/features/usage/model/spending";
import type { Whose } from "@/features/usage/model/spending";
import { useShell } from "@/hooks/use-shell";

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
    <Screen title="Spending">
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
