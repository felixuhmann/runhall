import { randomUUID } from "node:crypto";
import { expect, it } from "vite-plus/test";
import { requestsAbout, untilRun } from "./harness.ts";
import { holdRequest, shop, teach, tokensUsed, untilDraft } from "./teaching.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

it("is written once and paid once when the first worker dies", { timeout: 90_000 }, async () => {
  await noticeLostWorkersAfter(3);
  const place = await shop();
  const { owner, take, thread, workspaceId } = place;
  const first = await startWorkerProcess();
  await untilRun(owner, thread, "complete");
  const before = await tokensUsed(workspaceId);
  const customer = "Jay " + randomUUID();
  const held = holdRequest(customer);
  await teach(place, customer);
  await held;
  await first.end("SIGKILL");
  await startWorkerProcess();
  await expect(untilDraft(owner, take, "ready")).resolves.toMatchObject({
    name: "send-order-fur-buro",
  });
  expect(requestsAbout(customer)).toHaveLength(2);
  await expect(tokensUsed(workspaceId)).resolves.toBe(before + 25);
});
