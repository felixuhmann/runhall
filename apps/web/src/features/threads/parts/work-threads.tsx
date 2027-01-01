import { isUnderWay } from "@company/shared";
import type { WorkThread } from "@company/shared";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { conversationPath } from "@/features/chat/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { formatAgo, formatInstant } from "@/lib/format/time";

function stateOf({ isWaiting, waitsForDevice, status }: WorkThread) {
  if (isWaiting) {
    return "Waits for an answer";
  }
  if (waitsForDevice) {
    return "Waits for your computer";
  }
  return isUnderWay(status)
    ? "Working"
    : { paused: "Paused", stopped: "Stopped", complete: "Finished" }[status];
}

/** Where agents work on something. Everyone sees only the threads that they can open. */
export function WorkThreads({ threads }: { threads: Array<WorkThread> }) {
  const { workspace } = useShell();
  return threads.length === 0 ? null : (
    <section aria-label="Threads" className="grid gap-2 pt-6">
      <h2 className="text-muted-foreground">Threads</h2>
      <ul className="grid gap-2">
        {threads.map((thread) => (
          <li key={thread.id}>
            <Item
              variant="outline"
              size="xs"
              render={<Link to={conversationPath(workspace.id, thread.agent.id, thread.id)} />}
            >
              <ItemMedia>
                <AgentFace face={thread.agent.face} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle>{thread.agent.name}</ItemTitle>
                <ItemDescription>
                  {stateOf(thread)}
                  {" · "}
                  <time dateTime={thread.at} title={formatInstant(thread.at)}>
                    {formatAgo(thread.at)}
                  </time>
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </ItemActions>
            </Item>
          </li>
        ))}
      </ul>
    </section>
  );
}
