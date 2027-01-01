import type { RoutineNews, RoutineTrouble, Inbox as Entries } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock, Inbox, MessageSquareText } from "lucide-react";
import { useParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { EmptyState, ErrorText } from "@/components/common/feedback";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { conversationPath } from "@/features/chat/model/address";
import { inboxQuery } from "@/features/inbox/api/queries";
import { NextEntry } from "@/features/inbox/components/entry-actions";
import { useNext, nothing } from "@/features/inbox/hooks/use-next-entry";
import { inboxPath, routineNewsPath } from "@/features/inbox/model/inbox";
import { AgentFace } from "@/features/people/parts/names";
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

function NewsOfRoutine({ inbox, routineId }: { inbox: Entries; routineId: string }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { queryKey } = inboxQuery(workspace.id);
  const { next, goOn } = useNext(routineNewsPath(workspace.id, routineId));
  const findIn = ({ routines }: Entries) =>
    routines.find(({ routine }) => routine.id === routineId);
  const news = findIn(inbox);
  const read = useRead({ id: routineId, trouble: news?.items ?? [] });
  const thread = news?.items.flatMap((item) =>
    "conversationId" in item && item.conversationId ? [item.conversationId] : [],
  )[0];
  return (
    <Screen
      title={news?.routine.name ?? "News"}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={<NextEntry next={next} />}
    >
      {news && news.items.length > 0 ? (
        <>
          <ul aria-label="What happened" className="grid gap-4">
            {news.items.map((item) => (
              <TroubleItem key={item.kind} item={item} agent={news.agent} />
            ))}
          </ul>
          {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
          <div className="flex flex-wrap gap-2">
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
            <PendingButton
              icon={Check}
              variant="outline"
              pending={read.isPending}
              onClick={() => {
                read.mutate(undefined, {
                  onSuccess: () => {
                    // Something can have happened since.
                    if (!findIn(client.getQueryData(queryKey) ?? nothing)) {
                      goOn();
                    }
                  },
                });
              }}
            >
              Mark as read
            </PendingButton>
          </div>
        </>
      ) : (
        <EmptyState
          icon={Inbox}
          title="Nothing new here"
          body="You have read it, the routine works again, or it is in Trash."
        />
      )}
    </Screen>
  );
}

function TroubleItem({ item, agent }: { item: RoutineTrouble; agent: RoutineNews["agent"] }) {
  const { line, why } = describeTrouble(item);
  return (
    <li className="flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
      <AgentFace face={agent.face} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="text-xs text-muted-foreground">
          {agent.name} · {formatAgo(item.at)}
        </p>
        <p className="font-medium">{line}</p>
        <p className="whitespace-pre-wrap text-muted-foreground">{why}</p>
      </div>
    </li>
  );
}
