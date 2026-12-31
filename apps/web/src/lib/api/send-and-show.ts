import type { QueryClient, DataTag, QueryKey } from "@tanstack/react-query";

/**
 * Sends a change and shows its answer. When something else arrived meanwhile or is still loading,
 * nobody can tell which of the two is newer, so it loads again instead. That it is gone counts too.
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
  const found = cache.find({ queryKey });
  const now = found?.state;
  if (
    // The counts of one that was removed and made again start from the beginning.
    found === query &&
    now?.dataUpdateCount === before?.dataUpdateCount &&
    now?.errorUpdateCount === before?.errorUpdateCount &&
    now?.fetchStatus !== "fetching"
  ) {
    client.setQueryData<Data>(queryKey, saved);
  } else {
    await client.invalidateQueries({ queryKey });
  }
  return saved;
}
