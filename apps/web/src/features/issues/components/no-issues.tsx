import { Bookmark, CalendarClock, CircleDot, ListFilter, X, Zap } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { issuesPath } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { hasFilter } from "@/features/issues/model/arrangement";
import { useShell } from "@/hooks/use-shell";

export function MissingView() {
  const { workspace } = useShell();
  return (
    <EmptyState
      icon={Bookmark}
      title="This view is unavailable"
      body="Someone may have deleted it. Its issues are still in the other views."
    >
      <LinkButton icon={Zap} to={issuesPath(workspace.id)}>
        Open Active
      </LinkButton>
    </EmptyState>
  );
}

/** Says why a list has no issues. */
export function NoIssues({
  address,
  onClearFilters,
}: {
  address: IssueAddress;
  onClearFilters: () => void;
}) {
  if (hasFilter(address)) {
    return (
      <EmptyState
        icon={ListFilter}
        title="No issues match these filters"
        body="Other issues in this list are hidden by them."
      >
        <Button variant="outline" onClick={onClearFilters}>
          <X aria-hidden data-icon="inline-start" />
          Clear filters
        </Button>
      </EmptyState>
    );
  }
  if (address.fromSales) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="No follow-ups"
        body="A follow-up is an issue that belongs to a deal. Add one here or on the page of the deal."
      />
    );
  }
  return (
    <EmptyState
      icon={CircleDot}
      title="No issues here"
      body={
        address.view === "mine"
          ? "Open issues assigned to you show up here."
          : "An issue is one thing to get done. Everyone in this workspace sees it."
      }
    />
  );
}
