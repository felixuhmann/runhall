import { z } from "zod";
import { outside } from "../../tools/tool.ts";
import { endCommand, withCommand } from "../commands.service.ts";
import { onComputer } from "../host.service.ts";

export const stopCommand = outside({
  offered: onComputer,
  setting: null,
  follows: "run_command",
  card: null,
  description: "Ends a command and everything it started, and returns its output.",
  input: z.object({ id: z.string() }),
  run: (context, { id }) =>
    withCommand(context, id, ({ host, thread }, key, watch) =>
      endCommand(host, thread, key, context.signal, watch),
    ),
});
