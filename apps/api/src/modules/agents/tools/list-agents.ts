import { z } from "zod";
import { reads } from "../../tools/tool.ts";
import { jobOf } from "../agents.rules.ts";

export const listAgents = reads({
  setting: null,
  description: "Names, IDs and jobs of the agents you can hand work to.",
  input: z.object({}),
  run: ({ inRecords }) =>
    inRecords(async ({ records }) =>
      (await records.agents.usable()).map(({ id, name, instructions }) => ({
        id,
        name,
        job: jobOf(instructions),
      })),
    ),
});
