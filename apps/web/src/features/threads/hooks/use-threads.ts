import type { ConversationList, ThreadPlace } from "@company/shared";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { useParams } from "react-router";
import { conversationQuery } from "@/features/chat/api/queries";
import { conversationsQuery, threadQuery } from "@/features/threads/api/queries";
import { useShell } from "@/hooks/use-shell";

const threadsIn = (data: InfiniteData<ConversationList> | undefined) =>
  data?.pages.flatMap((page) => page.conversations) ?? [];

export function useThreads(agentId: string | null, place: ThreadPlace) {
  const { workspace } = useShell();
  const query = useInfiniteQuery(conversationsQuery(workspace.id, agentId, place));
  const threads = threadsIn(query.data);
  const open = useOpenThread();
  const last = threads.at(-1);
  // An open thread that is older than what is loaded stands at the end until its own page is there.
  if (query.hasNextPage && open?.place.kind === place && last && open.at < last.at) {
    threads.push(open);
  }
  // Each answer counts the threads in every place.
  return { query, threads, counts: query.data?.pages.at(-1)?.counts };
}

/** Undefined for a task, which stands in no list. The screen of the thread loads the messages. */
function useOpenThread() {
  const { workspace } = useShell();
  const { conversationId = "" } = useParams();
  const { data: isListed = false } = useQuery({
    ...conversationQuery(workspace.id, conversationId),
    enabled: false,
    select: ({ events }) => events[0]?.kind !== "task",
  });
  const { data } = useQuery({ ...threadQuery(workspace.id, conversationId), enabled: isListed });
  return isListed ? data : undefined;
}
