import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { z } from "zod";

// Speaks like `codex app-server`, asks more than once about the same command, and answers with another
// model than it was asked for.
const message = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().optional(),
  result: z.object({ decision: z.string() }).optional(),
});
const say = (it: object) => process.stdout.write(JSON.stringify(it) + "\n");
const answers: Record<string, string> = {};
const waiting = new Map<string, () => void>();
const ask = (name: string, more: object = {}) =>
  new Promise<void>((done) => {
    waiting.set(name, done);
    const params = { itemId: "exec-1", command: "true", cwd: process.cwd(), ...more };
    say({ id: name, method: "item/commandExecution/requestApproval", params });
  });
const command = (more: object = {}) => ({
  item: {
    type: "commandExecution",
    id: "exec-1",
    command: "true",
    cwd: process.cwd(),
    processId: null,
    status: "inProgress",
    aggregatedOutput: null,
    exitCode: null,
    ...more,
  },
});

const tokens = {
  inputTokens: 10,
  cachedInputTokens: 0,
  cacheWriteInputTokens: 0,
  outputTokens: 5,
};

async function work() {
  const its = { threadId: "thread", turnId: "turn" };
  say({ method: "model/rerouted", params: { ...its, fromModel: "asked", toModel: "another" } });
  say({ method: "item/started", params: command() });
  await ask("first");
  await ask("child", { approvalId: "a" });
  await ask("network", { networkApprovalContext: { host: "example.com", protocol: "https" } });
  await ask("stdin", { kind: "writeStdin", approvalId: "b" });
  await ask("again");
  writeFileSync("answers.json", JSON.stringify(answers));
  say({ method: "item/completed", params: command({ status: "completed", exitCode: 0 }) });
  say({
    method: "item/completed",
    params: { item: { type: "agentMessage", text: "Done", phase: "final_answer" } },
  });
  say({
    method: "thread/tokenUsage/updated",
    params: { ...its, tokenUsage: { total: tokens, last: tokens } },
  });
  say({ method: "turn/completed", params: { turn: { id: "turn", status: "completed" } } });
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, result } = message.parse(JSON.parse(line));
  if (!method) {
    answers[String(id)] = result?.decision ?? "error";
    waiting.get(String(id))?.();
  } else if (id !== undefined) {
    say({ id, result: { thread: { id: "thread" }, model: "asked", turn: { id: "turn" } } });
    if (method === "turn/start") {
      void work();
    }
  }
});
