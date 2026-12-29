import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vite-plus/test";
import { controlServer, giveComputer } from "./control-server.ts";
import { bareDesk, listen, stepOf } from "./devices.ts";
import { requestsAbout, unrestricted, untilRun } from "./harness.ts";
import { holdRequest, savedDraft, shop, teach, tokensUsed, untilDraft } from "./teaching.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const draft = (name: string) =>
  stepOf("", { callId: "save", tool: "save_draft", input: { ...savedDraft, name } });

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

it("is saved once on a device when a frozen worker wakes up", { timeout: 90_000 }, async () => {
  await noticeLostWorkersAfter(3);
  const { origin } = await listen({ limits: { report: 60_000 } });
  const it = await bareDesk(origin);
  const { mira: owner, workspaceId, agentId, line } = it;
  const computer = await controlServer();
  await giveComputer({ workspaceId, agentId, userId: owner.id }, computer.port);
  const first = await startWorkerProcess();
  const thread = await it.ask("Begin");
  (await line.begin()).say(2, stepOf("Ready."));
  await line.next("stop");
  await untilRun(owner, thread, "complete");
  const take = { ...thread, recordingId: randomUUID() };
  await teach({ owner, computer, take });
  const one = await line.begin();
  await first.freezeAtRest();
  await startWorkerProcess();
  const two = await line.begin();
  expect(await line.next("stop")).toMatchObject({ turnId: one.turnId });
  // Both have something to save, and only one of them has the turn.
  one.say(2, draft("first-one"));
  first.wake();
  two.say(2, draft("second-one"));
  await expect(untilDraft(owner, take, "ready")).resolves.toMatchObject({ name: "second-one" });
  await vi.waitFor(async () => {
    expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(0);
  });
  expect(line.heard.filter(({ type }) => type === "begin")).toEqual([]);
  await expect(tokensUsed(workspaceId)).resolves.toBe(0);
});
