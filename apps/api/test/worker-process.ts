import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { onTestFinished } from "vite-plus/test";
import { env, modelServer, unrestricted } from "./harness.ts";

/** For jobs added from now on. The product waits ten seconds, the least that pg-boss itself accepts. */
export const noticeLostWorkersAfter = (seconds: number) =>
  unrestricted((tx) => tx.$executeRaw`UPDATE pgboss.queue SET heartbeat_seconds = ${seconds}`);

export async function startWorkerProcess(preload?: string) {
  const imports = preload ? ["--import", preload] : [];
  const name = `worker ${randomUUID()}`;
  const worker = spawn(process.execPath, ["--import", "tsx", ...imports, "src/worker.ts"], {
    cwd: resolve(import.meta.dirname, ".."),
    env: {
      ...process.env,
      DATABASE_URL: env.DATABASE_URL,
      BASE_URL: env.BASE_URL,
      NODE_ENV: "development",
      PGAPPNAME: name,
      PRIVATE_MODEL_ORIGINS: modelServer.origin,
      TEST_TOOL_PORT: new URL(modelServer.origin).port,
      // No Docker is there, so a computer is only where its row says.
      DOCKER_SOCKET: "/nonexistent/docker.sock",
      COMPUTER_IMAGE: "runhall-none",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  onTestFinished(() => {
    worker.kill("SIGKILL");
  });
  let printed = "";
  const exit = new Promise<number | null>((resolveExit) => {
    worker.once("exit", resolveExit);
  });
  await new Promise<void>((ready, fail) => {
    for (const stream of [worker.stdout, worker.stderr]) {
      stream.on("data", (data: Buffer) => {
        printed += data.toString();
        if (printed.includes("Worker ready")) {
          ready();
        }
      });
    }
    worker.once("exit", () => {
      fail(new Error("The worker stopped. " + printed));
    });
  });
  const freeze = () => worker.kill("SIGSTOP");
  const wake = () => worker.kill("SIGCONT");
  return {
    printed: () => printed,
    /** Resolves with its exit code, which is null after SIGKILL. */
    end: (signal: "SIGTERM" | "SIGKILL") => {
      worker.kill(signal);
      return exit;
    },
    freeze,
    /** Not in the middle of a transaction, which would keep its locks until the worker dies. */
    freezeAtRest: async () => {
      for (;;) {
        freeze();
        const [open] = await unrestricted(
          (tx) => tx.$queryRaw<[{ count: number }]>`
            SELECT count(*)::int AS "count" FROM pg_stat_activity
            WHERE "application_name" = ${name} AND "xact_start" IS NOT NULL`,
        );
        if (open.count === 0) {
          return;
        }
        wake();
        await sleep(20);
      }
    },
    wake,
  };
}
export type WorkerProcess = Awaited<ReturnType<typeof startWorkerProcess>>;
