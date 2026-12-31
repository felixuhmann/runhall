import type { UseQueryResult } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/call";
import { isUnsaved, subscribe } from "@/lib/leaving";
import { LoadedScreen } from "./loaded-screen.tsx";

/**
 * A dialog with words that are saved nowhere stays when what it is about is gone, so that its writer
 * can still use them. It is asked together with the query, because what a component gets from above
 * can be older than the draft that was just saved.
 */
export function useKept<Data>(query: UseQueryResult<Data>) {
  const hasDraft = useSyncExternalStore(subscribe, isUnsaved);
  return hasDraft && query.data !== undefined ? { ...query, error: null } : query;
}

/** One thing on a screen of its own, or `missing` once it is gone. */
export function Shown<Data>({
  query,
  missing,
  children,
}: {
  query: Pick<UseQueryResult<Data>, "data" | "error" | "isFetching" | "refetch">;
  missing: ReactNode;
  children: (data: Data) => ReactNode;
}) {
  const { workspace } = useShell();
  return codeOf(query.error) === "not_found" ? (
    missing
  ) : (
    <LoadedScreen query={query} workspace={workspace}>
      {children}
    </LoadedScreen>
  );
}
