import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { chatgpt } from "./commands/chatgpt.ts";
import { connect } from "./commands/connect.ts";
import { run } from "./commands/run.ts";
import { token } from "./commands/token.ts";
import { versionOf } from "./connection/update.ts";
import { claude } from "./harnesses/claude/index.ts";
import { codex } from "./harnesses/codex/index.ts";
import { thisHost } from "./system/host.ts";

/**
 * Does what the arguments say, and returns the exit code. `program` is the file that runs now. People
 * copy `connect` and `chatgpt` from Runhall. The service has `run`, and Codex has `token`.
 */
export async function runCommand(
  args: Array<string>,
  {
    program,
    say,
    stopped,
  }: { program: string; say: (line: string) => void; stopped: () => AbortSignal },
): Promise<number> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { name: { type: "string" }, foreground: { type: "boolean", default: false } },
  });
  const [command = "", target, turn, account] = positionals;
  if (!target || !["connect", "run", "chatgpt", "token"].includes(command)) {
    throw new Error("Use the command from Your devices in Runhall.");
  }
  if (command === "token") {
    return token(target, turn, account, say);
  }
  const signal = stopped();
  const host = thisHost();
  if (command === "chatgpt") {
    await chatgpt(host, target, { say, signal });
    return 0;
  }
  const file = await readFile(program);
  if (command === "run") {
    const harnesses = [claude(host, target), codex(host, target)];
    return run(host, target, versionOf(file), { say, signal, harnesses });
  }
  const { name, foreground: isForeground } = values;
  return connect(host, target, { name, isForeground, program: file, say, signal });
}
