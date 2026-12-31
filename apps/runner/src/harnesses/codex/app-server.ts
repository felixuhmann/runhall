import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { z } from "zod";

type Json = z.core.util.JSONType;
const requestId = z.union([z.string(), z.number()]);
type RequestId = z.infer<typeof requestId>;
const line = z.union([
  /** A notice, or with an ID a question. */
  z.object({ method: z.string(), params: z.unknown(), id: requestId.optional() }),
  z.object({ id: requestId, error: z.object({ message: z.string() }) }),
  z.object({ id: requestId, result: z.json() }),
]);
export type Heard = Extract<z.infer<typeof line>, { method: string }>;

/**
 * Starts `codex app-server` and talks to it in JSON-RPC, with one message in each line. `hear` gets
 * what it says by itself, in order, and must not wait for anything.
 */
export function startAppServer(
  program: string,
  args: Array<string>,
  { cwd, env, hear }: { cwd: string; env: NodeJS.ProcessEnv; hear: (heard: Heard) => void },
) {
  const child = spawn(program, [...args, "app-server", "--listen", "stdio://"], {
    cwd,
    env,
    detached: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const asked = new Map<RequestId, PromiseWithResolvers<Json>>();
  const ended = new Promise<void>((done) => {
    const end = () => {
      for (const { reject } of asked.values()) {
        reject(new Error("Codex ended"));
      }
      done();
    };
    child.once("error", end);
    child.once("close", end);
  });
  // It says that by ending.
  child.stdin.on("error", () => undefined);
  const say = (message: object) => child.stdin.write(JSON.stringify(message) + "\n");
  let isShut = false;
  const sayIfOpen = (message: object) => {
    if (!isShut) {
      say(message);
    }
  };

  const take = (message: z.infer<typeof line>) => {
    if ("method" in message) {
      hear(message);
      return;
    }
    const answer = asked.get(message.id);
    asked.delete(message.id);
    if ("error" in message) {
      answer?.reject(new Error(message.error.message));
    } else {
      answer?.resolve(message.result);
    }
  };
  createInterface({ input: child.stdout }).on("line", (text) => {
    try {
      take(line.parse(JSON.parse(text)));
    } catch {
      // Another version can speak in another way. That ends one turn, and not the runner.
      child.kill();
    }
  });

  let last = 0;
  const ask = async (method: string, params: object): Promise<Json> => {
    const answer = Promise.withResolvers<Json>();
    if (child.exitCode !== null) {
      throw new Error("Codex ended");
    }
    last += 1;
    asked.set(last, answer);
    say({ id: last, method, params });
    return answer.promise;
  };
  return {
    child,
    ended,
    /** From now on it hears nothing any more, except that its turn is interrupted. */
    shut: () => {
      isShut = true;
    },
    interrupt: (turn: { threadId: string; turnId: string }) => ask("turn/interrupt", turn),
    request: async (method: string, params: object): Promise<Json> => {
      if (isShut) {
        throw new Error("The turn is over");
      }
      return ask(method, params);
    },
    notify: (method: string) => {
      sayIfOpen({ method });
    },
    reply: (id: RequestId, result: object) => {
      sayIfOpen({ id, result });
    },
    refuse: (id: RequestId) => {
      sayIfOpen({ id, error: { code: -32_601, message: "This is not available here." } });
    },
  };
}
export type AppServer = ReturnType<typeof startAppServer>;
