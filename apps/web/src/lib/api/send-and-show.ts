import type { QueryClient, DataTag, QueryKey } from "@tanstack/react-query";
import { codeOf } from "./refusal.ts";

/**
 * Sends a change and shows its answer. When something else arrived meanwhile or is still loading,
 * nobody can tell which of the two is newer, so it loads again too. If that fails, the answer shows and
 * counts as out of date, because nobody should see the state from before what they saved. What is gone
 * or forgotten by then stays so.
 */
export async function sendAndShow<Data>(
  client: QueryClient,
  { queryKey }: { queryKey: DataTag<QueryKey, Data, Error> },
  send: () => Promise<Data>,
): Promise<Data> {
  const cache = client.getQueryCache();
  const query = cache.find({ queryKey });
  const before = query?.state;
  const saved = await send();
  const isForgotten = () => cache.find({ queryKey }) !== query;
  if (isForgotten()) {
    await client.invalidateQueries({ queryKey });
    return saved;
  }
  if (
    !query ||
    (query.state.dataUpdateCount === before?.dataUpdateCount &&
      query.state.errorUpdateCount === before.errorUpdateCount &&
      query.state.fetchStatus !== "fetching")
  ) {
    client.setQueryData<Data>(queryKey, saved);
    return saved;
  }
  const showUnlessGone = () => {
    if (!isForgotten() && codeOf(query.state.error) !== "not_found") {
      client.setQueryData<Data>(queryKey, saved);
    }
  };
  // What began to load before the answer can bring the state from before the change.
  await client.cancelQueries({ queryKey, exact: true });
  if (query.state.data === before?.data) {
    showUnlessGone();
  }
  const isOnScreen = query.isActive();
  const count = query.state.dataUpdateCount;
  await client.invalidateQueries({ queryKey });
  if (isOnScreen && query.state.dataUpdateCount === count) {
    showUnlessGone();
    await client.invalidateQueries({ queryKey, exact: true, refetchType: "none" });
  }
  return saved;
}
