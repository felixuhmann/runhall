import { searchInput } from "@company/shared";
import type { SearchResults } from "@company/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { searchQuery } from "@/features/search/api/queries";
import { NOTHING_FOUND, bestMatch } from "@/features/search/model/results";

const TYPING_MS = 200;

/** Searches what someone types, once they pause, and keeps what is selected among the results. */
export function useSearch(workspaceId: string) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text);
    }, TYPING_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);

  const input = searchInput.safeParse({ query });
  const { data, error, isFetching, isPlaceholderData } = useQuery({
    ...searchQuery(workspaceId, input.data?.query ?? ""),
    enabled: input.success,
    placeholderData: keepPreviousData,
  });
  const found = (text.trim() && data) || NOTHING_FOUND;
  // Enter opens the best match, not the one that was selected among the results before.
  const [chosen, setChosen] = useState<{ id: string; among: SearchResults | undefined }>({
    id: "",
    among: undefined,
  });
  return {
    text,
    setText,
    /** What the results are for. */
    query,
    found,
    error,
    /** Whether the results are of the words before. */
    isOld: query !== text || isPlaceholderData,
    isSettled: query === text && !isFetching,
    selected: chosen.among === data ? chosen.id : (bestMatch(found) ?? chosen.id),
    select: (id: string) => {
      setChosen({ id, among: data });
    },
  };
}
