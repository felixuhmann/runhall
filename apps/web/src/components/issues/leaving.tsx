import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorText } from "@/components/feedback";
import { Spinner } from "@/components/ui/spinner";
import { useShell } from "@/hooks/use-shell";
import { describeLeaving } from "@/lib/issues";
import { explain } from "@/lib/messages";
import { issuesQuery } from "@/lib/queries";

/**
 * What the question before someone leaves says about their open issues. It counts them while
 * `isAsked`. Until the number is known, the question is incomplete and `details` says why.
 */
export function useLeaving(who: string, userId: string, isAsked: boolean) {
  const { workspace } = useShell();
  const { data, error, isFetching, refetch } = useQuery({
    ...issuesQuery(workspace.id),
    enabled: isAsked,
    refetchInterval: false,
  });
  if (data && !error && !isFetching) {
    return { sentence: describeLeaving(who, data.issues, userId), isIncomplete: false };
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
          Counting open issues…
        </p>
      ),
  };
}
