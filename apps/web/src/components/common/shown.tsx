import { hashKey, useQuery } from "@tanstack/react-query";
import type { QueryKey, UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import { useContext, useMemo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { codeOf } from "@/lib/api/refusal";
import { isUnsavedOn, subscribe } from "@/lib/leaving";
import { DraftPlace } from "./draft-place.ts";
import { LoadedScreen } from "./loaded-screen.tsx";

type Loading<Data> = Pick<UseQueryResult<Data>, "data" | "error" | "isFetching" | "refetch">;
type RecordQuery<Answer, Data, Key extends QueryKey> = UseQueryOptions<Answer, Error, Data, Key>;

/**
 * Loads one record. It stays when it is gone while something that someone wrote on it is saved
 * nowhere, so that they can still use their words. What they write anywhere else, also on another
 * record, never brings back what they may no longer see. `gone` is why it is gone, also while it
 * stays.
 */
export function KeptRecord<Answer, Data, Key extends QueryKey>({
  query: options,
  children,
}: {
  query: RecordQuery<Answer, Data, Key>;
  children: (query: Loading<Data>, gone: Error | null) => ReactNode;
}) {
  const { data, error, isFetching, refetch } = useQuery(options);
  const record = hashKey(options.queryKey);
  // Asked together with the query, because what a component gets from above can be older than the
  // draft that was just saved.
  const hasDraft = useSyncExternalStore(subscribe, () => isUnsavedOn(record));
  const isKept = hasDraft && data !== undefined;
  const around = useContext(DraftPlace);
  const place = useMemo(
    () => ({ ...around, records: [...around.records, record] }),
    [around, record],
  );
  return (
    <DraftPlace value={place}>
      {children(
        isKept ? { data, error: null, isFetching, refetch } : { data, error, isFetching, refetch },
        codeOf(error) === "not_found" ? error : null,
      )}
    </DraftPlace>
  );
}

/** One record on a screen of its own, or `missing` once it is gone. */
export const Shown = <Answer, Data, Key extends QueryKey>({
  query: options,
  missing,
  children,
}: {
  query: RecordQuery<Answer, Data, Key>;
  missing?: ReactNode;
  children: (data: Data, gone: Error | null) => ReactNode;
}) => (
  <KeptRecord query={options}>
    {(query, gone) =>
      missing !== undefined && codeOf(query.error) === "not_found" ? (
        missing
      ) : (
        <LoadedScreen query={query}>{(data) => children(data, gone)}</LoadedScreen>
      )
    }
  </KeptRecord>
);
