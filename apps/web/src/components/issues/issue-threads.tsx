import { isUnderWay } from "@company/shared";
import type { IssueThread } from "@company/shared";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { AgentFace } from "@/components/names";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { useShell } from "@/hooks/use-shell";
import { conversationPath } from "@/lib/conversations";
import { formatAgo, formatInstant } from "@/lib/messages";

const stateOf = ({ isWaiting, waitsForDevice, status }: IssueThread) =>
  isWaiting
    ? "Waits for an answer"
    : waitsForDevice
      ? "Waits for your computer"
      : isUnderWay(status)
        ? "Working"
        : { paused: "Paused", stopped: "Stopped", complete: "Finished" }[status];

/** Where agents work on an issue. Everyone sees only the threads that they can open. */
export function IssueThreads({ threads }: { threads: Array<IssueThread> }) {
  const { workspace } = useShell();
  return threads.length === 0 ? null : (
    <section aria-label="Threads" className="grid gap-2 pt-6">
      <h2 className="text-sm font-medium">Threads</h2>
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
