import { z } from "zod";
import { startWorker } from "../src/app/jobs.ts";
import { runtimeOptions } from "../src/app/options.ts";
import type { Family } from "../src/modules/tools/registry.ts";
import { outside } from "../src/modules/tools/tool.ts";
import { dockerClient } from "../src/platform/docker.ts";
import { readEnv } from "../src/platform/env.ts";

/** Each checkpoint is observed by the parent process, which can cut the reply or kill this one. */
const testTools = (["ask", "on"] as const).map((rule): Family => {
  const name = "post_" + rule;
  return {
    rule,
    tools: {
      [name]: outside({
        offered: ({ agentId }) => !!agentId,
        description: "Deliver the letter.",
        input: z.object({ port: z.number() }),
        setting: { title: "Post", about: "Deliver a letter." },
        card: async () => ({ title: "Send mail", content: { kind: "fields", fields: [] } }),
        run: async ({ markSent, signal }, { port }) => {
          const visit = async (path: string) =>
            (await fetch("http://127.0.0.1:" + port + path, { signal })).text();
          await visit("/before");
          if (!(await markSent({ name }))) {
            await visit("/blocked");
            return { output: "Not sent.", isDone: false };
          }
          await visit("/marked");
          return { output: await visit("/deliver"), isDone: true };
        },
      }),
    },
  };
});

// The worker of the product, with two tools more.
const env = readEnv(process.env);
const options = { ...runtimeOptions(env), testTools };
await options.embed("Ready");
const stop = await startWorker(options, env.DOCKER_SOCKET ? dockerClient(env.DOCKER_SOCKET) : null);
console.info("Worker ready");

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
