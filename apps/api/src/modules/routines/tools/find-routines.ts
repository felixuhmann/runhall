import { z } from "zod";
import { reads } from "../../tools/tool.ts";
import { found, suggestedBefore } from "../found-routines.service.ts";
import { runsOf } from "../overview.service.ts";

export const findRoutines = reads({
  setting: { title: "Find routines", about: "Lists its routines and how they stand." },
  description:
    "Lists your routines: the work that you do by yourself at certain times, when something happens or when a tool shows something new, again and again or once. Each has its starts, when it runs next by time, who sees it, and how its last run stands. runsLeft is null when it goes on until someone ends it. answersInThread is null when each run opens a new thread. When you mention one, link it as <routine:ID> with its ID. People see its name in place of the link, so do not repeat the name beside it. state is on, paused or finished. A run that waits needs a person or a computer. A time is missed when Runhall or the computer was off, or the thread was busy, until it was too late, or when too much happened within an hour, and skipped when the last run still worked. A run expired when nobody answered its cards before the next one. suggestions are the routines that you suggested with suggest_routine, the newest first. open waits for a person, and nobody wants one that was dismissed, so never suggest it again, also not in other words. Look here before you add or suggest one, and when a person asks what you do regularly or when you come back.",
  input: z.object({}),
  run: ({ agentId, inRecords }) =>
    inRecords(async ({ records }) => ({
      suggestions: (await records.suggestions.of(agentId)).map(suggestedBefore),
      routines: await Promise.all(
        (await records.routines.of(agentId)).map(async (row) =>
          found(row, await runsOf(records, row.id, 1)),
        ),
      ),
    })),
});
