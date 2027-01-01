import { happenedInWords, newsInWords } from "@company/shared";
import type { RoutineStart } from "@company/shared";
import { z } from "zod";
import { reads } from "../../tools/tool.ts";
import { asCalled } from "../events.rules.ts";
import { found, timesOf } from "../found-routines.service.ts";
import { RUNS_SHOWN, runsOf } from "../overview.service.ts";

const STARTED_BY = {
  time: "its time",
  hand: "a person or you, by hand",
  event: "something that happened",
  change: "something new that its tool showed",
} satisfies Record<RoutineStart, string>;

export const readRoutine = reads({
  setting: { title: "Read routines", about: "Opens a routine with its instruction and last runs." },
  description:
    "Returns a routine with its whole instruction, its starts as save_routine takes them, and its last runs. It can be one of yours, or one of another agent that search_pages found or a text links to as <routine:ID>. Only its own agent can change it. Read what a run did with read_thread and its threadId.",
  input: z.object({ routineId: z.uuid().toLowerCase() }),
  run: ({ agentId, inRecords }, { routineId }) =>
    inRecords(async ({ records }) => {
      const row = await records.routines.find(routineId);
      if (!row) {
        return "There is no routine with this ID that you can open.";
      }
      const runs = await runsOf(records, row.id, RUNS_SHOWN);
      return {
        ...found(row, runs),
        agent:
          row.agentId === agentId
            ? "you"
            : ((await records.actors.names([row.agentId])).get(row.agentId) ?? "another agent"),
        instruction: row.instruction,
        starts: timesOf(row).map(asCalled),
        runs: runs.map(({ conversationId, dueAt, startedBy, happened, news, state }) => ({
          threadId: conversationId,
          at: dueAt,
          startedBy: STARTED_BY[startedBy],
          happened: happened ? happenedInWords(happened) : news && newsInWords(news),
          state,
        })),
      };
    }),
});
