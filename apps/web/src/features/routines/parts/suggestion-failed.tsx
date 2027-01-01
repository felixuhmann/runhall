import type { UseQueryResult } from "@tanstack/react-query";
import { NotLoaded } from "@/components/common/feedback";
import { explain } from "@/lib/api/explain";

/** In place of a suggestion, or of the list of them, so that nobody takes it for none. */
export function SuggestionFailed({
  what,
  query,
}: {
  what: string;
  query: Pick<UseQueryResult, "data" | "error" | "isFetching" | "refetch">;
}) {
  return query.error && query.data === undefined ? (
    <NotLoaded query={query}>
      {what} did not load. {explain(query.error)}
    </NotLoaded>
  ) : null;
}
