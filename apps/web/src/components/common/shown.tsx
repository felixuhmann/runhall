import type { UseQueryResult } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { codeOf } from "@/lib/api/refusal";
import { isUnsavedIn, subscribe } from "@/lib/leaving";
import { DraftPlace } from "./draft-place.ts";
import { LoadedScreen } from "./loaded-screen.tsx";

/**
 * A record stays on the screen when it is gone while something that someone wrote on it is saved
 * nowhere, so that they can still use their words. `place` is the `DraftPlace` around it. Words that
 * stand anywhere else must not bring back what this person may no longer see. It is asked together
 * with the query, because what a component gets from above can be older than the draft that was just
 * saved.
 */
export function useKept<Data>(query: UseQueryResult<Data>, place: string) {
  const hasDraft = useSyncExternalStore(subscribe, () => isUnsavedIn(place));
  return hasDraft && query.data !== undefined ? { ...query, error: null } : query;
}

/** One thing on a screen of its own, or `missing` once it is gone. */
export function Shown<Data>({
  place = null,
  query,
  missing,
  children,
}: {
  /** The same as for `useKept`. */
  place?: string | null;
  query: Pick<UseQueryResult<Data>, "data" | "error" | "isFetching" | "refetch">;
  missing: ReactNode;
  children: (data: Data) => ReactNode;
}) {
  return codeOf(query.error) === "not_found" ? (
    missing
  ) : (
    <DraftPlace value={place}>
      <LoadedScreen query={query}>{children}</LoadedScreen>
    </DraftPlace>
  );
}
