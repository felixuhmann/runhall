import { z } from "zod";
import { registerFamily } from "../src/services/tools/registry.ts";
import { outside } from "../src/services/tools/tool.ts";

/** Each checkpoint is observed by the parent process, which can cut the reply or kill this one. */
for (const rule of ["ask", "on"] as const) {
  const name = "post_" + rule;
  registerFamily({
    rule,
    serverId: null,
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
  });
}
