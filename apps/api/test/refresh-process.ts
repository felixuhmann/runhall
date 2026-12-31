import { z } from "zod";
import { readEnv } from "../src/platform/env.ts";
import { runtimeOptions } from "../src/app/options.ts";
import { openToolCaller } from "./tool-calls.ts";

const [workspaceId, agentId, serverId, origin] = z
  .tuple([z.uuid(), z.uuid(), z.uuid(), z.url()])
  .parse(process.argv.slice(2));
const caller = openToolCaller({
  ...runtimeOptions(readEnv(process.env)),
  testToolOrigins: [origin],
});
const reader = { agentId, privateTo: null };
const work = { workspaceId, agentId, reader, serverId, version: 2 };
try {
  const proposal = await caller.prepare(work, "send");
  if (proposal.kind === "ready") {
    const outcome = await caller.call(
      work,
      proposal,
      { subject: "Hello" },
      new AbortController().signal,
      async () => true,
    );
    if (outcome.kind !== "success") {
      process.exitCode = 1;
    }
  } else {
    process.exitCode = 1;
  }
} finally {
  await caller.close();
}
