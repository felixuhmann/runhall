import type { Inbox, RoutineNews, RoutineTrouble } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Clock, MessageSquareText } from "lucide-react";
import { useParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { conversationPath } from "@/features/chat/model/address";
import { inboxQuery } from "@/features/inbox/api/queries";
import {
  EntryScreen,
  NewsButtons,
  NewsItem,
  NewsList,
  NothingNew,
} from "@/features/inbox/components/entry";
import { NextEntry } from "@/features/inbox/components/entry-actions";
import { useNextEntry } from "@/features/inbox/hooks/use-next-entry";
import { routineNewsPath, threadOfTrouble } from "@/features/inbox/model/inbox";
import { useRead } from "@/features/routines/api/mutations";
import { describeTrouble, routinePath } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatAgo } from "@/lib/format/time";

/** Mounts again for each routine, so that its title gets the focus. */
export function RoutineNewsScreen() {
  const { routineId = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query}>
      {(inbox) => <NewsOfRoutine key={routineId} inbox={inbox} routineId={routineId} />}
    </LoadedScreen>
  );
}

function NewsOfRoutine({ inbox, routineId }: { inbox: Inbox; routineId: string }) {
  const { workspace } = useShell();
  const { next, goOnIfGone } = useNextEntry(routineNewsPath(workspace.id, routineId));
  const news = inbox.routines.find(({ routine }) => routine.id === routineId);
  const read = useRead({ id: routineId, trouble: news?.items ?? [] });
  const thread = threadOfTrouble(news?.items ?? []);
  return (
    <EntryScreen title={news?.routine.name} actions={<NextEntry next={next} />}>
      {news && news.items.length > 0 ? (
        <>
          <NewsList>
            {news.items.map((item) => (
              <TroubleItem key={item.kind} item={item} agent={news.agent} />
            ))}
          </NewsList>
          {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
          <NewsButtons
            isReading={read.isPending}
            onRead={() => {
              read.mutate(undefined, { onSuccess: goOnIfGone });
            }}
          >
            <LinkButton icon={Clock} to={routinePath(workspace.id, routineId)}>
              Open routine
            </LinkButton>
            {thread ? (
              <LinkButton
                icon={MessageSquareText}
                variant="outline"
                to={conversationPath(workspace.id, news.agent.id, thread)}
              >
                Open thread
              </LinkButton>
            ) : null}
          </NewsButtons>
        </>
      ) : (
        <NothingNew>You have read it, the routine works again, or it is in Trash.</NothingNew>
      )}
    </EntryScreen>
  );
}

function TroubleItem({ item, agent }: { item: RoutineTrouble; agent: RoutineNews["agent"] }) {
  const { line, why } = describeTrouble(item);
  return (
    <NewsItem by={agent}>
      <p className="text-xs text-muted-foreground">
        {agent.name} · {formatAgo(item.at)}
      </p>
      <p className="font-medium">{line}</p>
      <p className="whitespace-pre-wrap text-muted-foreground">{why}</p>
    </NewsItem>
  );
}
