import { z } from "zod";
import { outside } from "../../tools/tool.ts";
import { followCommand, withCommand } from "../commands.service.ts";
import { wait, WAIT } from "../computers.schemas.ts";
import { onComputer } from "../host.service.ts";

export const checkCommand = outside({
  offered: onComputer,
  setting: null,
  follows: "run_command",
  card: null,
  description: `Waits up to wait seconds (120 unless you say otherwise, ${WAIT} at most) for a command that is still running, and returns its output.`,
  input: z.object({ id: z.string(), wait }),
  run: (context, { id, wait: seconds }) =>
    withCommand(context, id, ({ host, thread }, key, watch) =>
      followCommand(host, thread, key, seconds, context.signal, watch),
    ),
});
