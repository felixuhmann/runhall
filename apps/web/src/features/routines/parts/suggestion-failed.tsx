import type { UseQueryResult } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { explain } from "@/lib/api/explain";

/** In place of a suggestion, or of the list of them, so that nobody takes it for none. */
export function SuggestionFailed({
  what,
  query: { data, error, isFetching, refetch },
}: {
  what: string;
  query: Pick<UseQueryResult, "data" | "error" | "isFetching" | "refetch">;
}) {
  return error && data === undefined ? (
    <div className="grid justify-items-start gap-2">
      <ErrorText>
        {what} did not load. {explain(error)}
      </ErrorText>
      <PendingButton
        icon={RotateCcw}
        size="sm"
        variant="outline"
        pending={isFetching}
        onClick={() => void refetch()}
      >
        Try again
      </PendingButton>
    </div>
  ) : null;
}
