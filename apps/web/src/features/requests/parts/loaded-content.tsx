import type { RequestContent } from "@company/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { CallContent } from "@/features/requests/parts/request-content";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export type ContentQuery = Pick<
  UseQueryResult<RequestContent>,
  "data" | "error" | "isFetching" | "refetch"
>;

/** What a call does, once it is there. Questions have a look of their own. */
export function LoadedContent({
  query: { data, error, isFetching, refetch },
}: {
  query: ContentQuery;
}) {
  const { workspace } = useShell();
  if (data) {
    return data.kind === "questions" ? null : <CallContent content={data} workspace={workspace} />;
  }
  if (!error) {
    return <Skeleton role="status" aria-label="Loading" className="h-16" />;
  }
  return (
    <div className="grid justify-items-start gap-2">
      <ErrorText>{explain(error)}</ErrorText>
      <PendingButton
        icon={RotateCcw}
        variant="outline"
        size="sm"
        pending={isFetching}
        onClick={() => void refetch()}
      >
        Try again
      </PendingButton>
    </div>
  );
}
