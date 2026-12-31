import { outside } from "../../tools/tool.ts";
import { sendCommand, watching } from "../commands.service.ts";
import { commandId, runInput, WAIT } from "../computers.schemas.ts";
import { onComputer, placeIn } from "../host.service.ts";
import { commandResult } from "../receipts.text.ts";

export const runCommand = outside({
  offered: onComputer,
  setting: {
    title: "Run commands",
    about: "Runs programs on its own computer and uses the internet.",
  },
  description: `Runs a bash command on your own computer as the user agent. sudo needs no password. It starts in this thread's folder. Nobody can answer a prompt, so pass flags such as -y, and start servers in the background with their output in a file. Returns the output and the exit code. After wait seconds (120 unless you say otherwise, ${WAIT} at most) you get its ID and the command goes on, for up to six hours.`,
  input: runInput,
  repeats: true,
  card: async (_, { command }) => ({
    title: "Run a command",
    content: { kind: "command", command },
  }),
  run: async (context, { command, wait: seconds }) => {
    const { host, thread } = placeIn(context);
    const id = commandId(context);
    const stopped = new AbortController();
    const onFull = async () => {
      if (!(await context.show({ id, command, output: "", isWaiting: true }))) {
        stopped.abort();
      }
    };
    const signal = AbortSignal.any([context.signal, stopped.signal]);
    try {
      const report = await sendCommand(
        { ...host, onFull },
        thread,
        { id, command, seconds },
        { ...context, signal },
        watching(context, id, command),
      );
      return commandResult(id, command, report);
    } catch (error) {
      if (stopped.signal.aborted) {
        return null;
      }
      throw error;
    }
  },
});
