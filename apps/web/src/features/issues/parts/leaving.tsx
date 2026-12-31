import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { describeOwned } from "@/features/customers/model/customers";
import { dealsQuery } from "@/features/deals/api/queries";
import { issuesQuery } from "@/features/issues/api/queries";
import { describeLeaving } from "@/features/issues/model/issues";
import { objectivesQuery } from "@/features/projects/api/queries";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/**
 * What the question before someone leaves says about their open work and their customers. It counts that while
 * `isAsked`. Until the number is known, the question is incomplete and `details` says why.
 */
export function useLeaving(who: string, userId: string, isAsked: boolean) {
  const { workspace } = useShell();
  const once = { enabled: isAsked, refetchInterval: false } as const;
  const issues = useQuery({ ...issuesQuery(workspace.id), ...once });
  const objectives = useQuery({ ...objectivesQuery(workspace.id), ...once });
  const companies = useQuery({ ...companiesQuery(workspace.id), ...once });
  const contacts = useQuery({ ...contactsQuery(workspace.id), ...once });
  const deals = useQuery({ ...dealsQuery(workspace.id), ...once });
  const all = [issues, objectives, companies, contacts, deals];
  const error = all.find((it) => it.error)?.error;
  const isFetching = all.some((it) => it.isFetching);
  const refetch = () => Promise.all(all.map((it) => it.refetch()));
  if (
    issues.data &&
    objectives.data &&
    companies.data &&
    contacts.data &&
    deals.data &&
    !error &&
    !isFetching
  ) {
    return {
      sentence:
        describeLeaving(who, issues.data, objectives.data, userId) +
        describeOwned(
          who,
          { companies: companies.data, contacts: contacts.data, deals: deals.data.deals },
          userId,
        ),
      isIncomplete: false,
    };
  }
  return {
    sentence: "",
    isIncomplete: true,
    details:
      error && !isFetching ? (
        <div className="grid justify-items-start gap-2">
          <ErrorText>{explain(error)}</ErrorText>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            <RotateCcw aria-hidden data-icon="inline-start" />
            Try again
          </Button>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden />
          Counting open work…
        </p>
      ),
  };
}
