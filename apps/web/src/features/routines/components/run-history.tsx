import { happenedInWords, newsInWords } from "@company/shared";
import type { PastRun, Routine } from "@company/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { conversationPath } from "@/features/chat/model/address";
import { historyQuery } from "@/features/routines/api/queries";
import { happenedText, timeOf, tookText } from "@/features/routines/model/routines";
import { RunOutcome } from "@/features/routines/parts/run-outcome";
import { useWaiting } from "@/features/routines/parts/use-waiting";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

// Cells of a row where there is room, and one below the other on a phone.
const CELLS = "flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 @2xl:flex-row @2xl:items-center";
const WHEN = "@2xl:w-40 @2xl:shrink-0";
const HAPPENED = "min-w-0 @2xl:flex-1";
const TOOK = "hidden @2xl:block @2xl:w-16";
const OUTCOME = "@2xl:w-40 @2xl:shrink-0";

/** What became of each of its times, the newest first. */
export function RunHistory({ routine }: { routine: Routine }) {
  const { workspace } = useShell();
  const query = useInfiniteQuery(historyQuery(workspace.id, routine.id));
  const waiting = useWaiting(routine);
  return (
    <section aria-label="Run history" className="@container grid gap-3 text-sm">
      <h2 className="font-semibold">Run history</h2>
      <Loaded query={query}>
        {({ pages }) => {
          const runs = pages.flatMap((page) => page.runs);
          return runs.length === 0 ? (
            <p className="text-muted-foreground">No runs yet</p>
          ) : (
            <div className="overflow-hidden rounded-xl border">
              <div
                aria-hidden
                className="hidden gap-4 border-b px-4 py-2.5 text-muted-foreground @2xl:flex"
              >
                <div className={CELLS}>
                  <span className={WHEN}>When</span>
                  <span className={HAPPENED}>What happened</span>
                  <span className={TOOK}>Took</span>
                  <span className={OUTCOME}>Outcome</span>
                </div>
                <span className="w-4" />
              </div>
              <ul aria-label="Runs" className="divide-y">
                {runs.map((run) => (
                  <Run
                    key={run.id}
                    run={run}
                    routine={routine}
                    isMine={waiting.some(({ routineRun }) => routineRun?.id === run.id)}
                  />
                ))}
              </ul>
            </div>
          );
        }}
      </Loaded>
      {query.isFetchNextPageError ? <ErrorText>{explain(query.error)}</ErrorText> : null}
      {query.hasNextPage ? (
        <PendingButton
          icon={ChevronDown}
          variant="outline"
          size="sm"
          className="justify-self-start"
          pending={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Show older runs
        </PendingButton>
      ) : null}
    </section>
  );
}

function Run({ run, routine, isMine }: { run: PastRun; routine: Routine; isMine: boolean }) {
  const { workspace } = useShell();
  const { conversationId, happened, news, line, tookSeconds } = run;
  const began = happened ? happenedInWords(happened) : news ? newsInWords(news) : null;
  const time = timeOf(run);
  return (
    <li className="relative flex items-center gap-4 px-4 py-3 has-[a]:hover:bg-muted/50">
      <div className={CELLS}>
        {conversationId ? (
          <Link
            to={conversationPath(workspace.id, routine.agent.id, conversationId)}
            className={`${WHEN} rounded-sm font-medium outline-none after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/50`}
          >
            {time}
          </Link>
        ) : (
          <span className={`${WHEN} font-medium`}>{time}</span>
        )}
        <p
          className={`${HAPPENED} order-last wrap-anywhere text-muted-foreground @2xl:order-none @2xl:text-foreground`}
        >
          {began ? <span className="block text-muted-foreground">{began}</span> : null}
          {happenedText(run, routine.pausedBecause)}
        </p>
        <span className={`${TOOK} text-muted-foreground tabular-nums`}>
          {tookSeconds === null ? null : tookText(tookSeconds)}
        </span>
        <span className={OUTCOME}>
          <RunOutcome run={run} isMine={isMine} hasLine={line !== null} />
        </span>
      </div>
      <span className="w-4 shrink-0 text-muted-foreground">
        {conversationId ? <ChevronRight aria-hidden className="size-4" /> : null}
      </span>
    </li>
  );
}
