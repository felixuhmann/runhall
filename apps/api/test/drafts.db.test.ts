import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import { giveComputer } from "./control-server.ts";
import { bareDevice, listen } from "./devices.ts";
import {
  askNew,
  modelServer,
  providerModel,
  requestsAbout,
  setBudget,
  setPersonBudget,
  stored,
  usedUp,
  usedUpBy,
  unrestricted,
  untilRun,
  work,
  join,
  person,
} from "./harness.ts";
import { holdRequest, recordingsLeft, shop, teach, tokensUsed, untilDraft } from "./teaching.ts";

/** What the scripted model says it used for one request. */
const ONE_REQUEST = 25;

beforeAll(async () => {
  await work({ limits: { retries: [100, 200] } });
});

/** A shop whose first run is over, so that only drafts cost something from here on. */
async function quietShop(model?: string) {
  const it = await shop(model);
  await untilRun(it.owner, it.thread, "complete");
  return { ...it, before: await tokensUsed(it.workspaceId) };
}

const skill = () => ({
  skillId: randomUUID(),
  name: "send-order",
  description: "Sends an order.",
  body: "1. Send it.",
  audience: { kind: "mine" as const },
  files: [],
});

it("turns what someone showed into the draft of a skill, with one request", async () => {
  const place = await quietShop();
  const { owner, agentId, take, workspaceId, before } = place;
  const customer = "Jay " + randomUUID();
  await teach(place, customer);
  expect(await untilDraft(owner, take, "ready")).toEqual({
    state: "ready",
    name: "send-order-fur-buro",
    description: "Sends an order in the shop. Use it when someone needs supplies.",
    body: `## What you need

- Customer (in the recording: ${customer})

## Steps

1. Open https://shop.example/order
2. Type the Customer into the field “Customer”
3. Ask the person to take over: Type something hidden into the field “Password”
4. Click the button “Send order”

## How to tell that it worked

The page says Order sent.`,
  });
  const requests = requestsAbout(customer);
  expect(requests).toHaveLength(1);
  // What the last page said helps to tell whether it worked.
  expect(JSON.stringify(requests[0]?.body)).toContain("Order sent");
  await expect(tokensUsed(workspaceId)).resolves.toBe(before + ONE_REQUEST);
  const { usage } = await stored(workspaceId);
  expect(usage).toMatchObject([{ personId: owner.id, agentId }]);
});

it("asks one question at most and uses the answer", async () => {
  const place = await quietShop();
  const { owner, take, workspaceId, before } = place;
  const customer = "Ask me " + randomUUID();
  await teach(place, customer);
  expect(await untilDraft(owner, take, "asking")).toEqual({
    state: "asking",
    question: "Which address do you use?",
  });
  const answers = await Promise.all(
    ["The office", "The office"].map((answer) =>
      owner.ask(endpoints.answerDraft, take, { answer }),
    ),
  );
  expect(answers.map(({ draft }) => draft.state)).not.toContain("asking");
  // The model asks again, and nobody sees that.
  const { body } = await untilDraft(owner, take, "ready");
  expect(body).toContain("- The person said: The office");
  await owner.ask(endpoints.answerDraft, take, { answer: "Another one" });
  await expect(untilDraft(owner, take, "ready")).resolves.toMatchObject({ body });
  expect(requestsAbout(customer)).toHaveLength(2);
  await expect(tokensUsed(workspaceId)).resolves.toBe(before + 2 * ONE_REQUEST);
});

it("leaves the draft as it is when its person skips the question", async () => {
  const place = await quietShop();
  const { owner, take } = place;
  const customer = "Ask me " + randomUUID();
  await teach(place, customer);
  await untilDraft(owner, take, "asking");
  const { draft } = await owner.ask(endpoints.answerDraft, take, { answer: " " });
  expect(draft).toMatchObject({ state: "ready", name: "send-order-fur-buro" });
  expect(requestsAbout(customer)).toHaveLength(1);
});

it("tries again when the model fails or gives no skill, and then lets its person decide", async () => {
  const place = await quietShop();
  const { owner, take, workspaceId, before } = place;
  const customer = "Say something wrong " + randomUUID();
  await teach(place, customer);
  await expect(untilDraft(owner, take, "failed")).resolves.toMatchObject({
    problem: "model_failed",
  });
  expect(requestsAbout(customer)).toHaveLength(3);
  await expect(tokensUsed(workspaceId)).resolves.toBe(before + 3 * ONE_REQUEST);
  expect(await owner.ask(endpoints.retryDraft, take, null)).toMatchObject({
    draft: { state: "writing" },
  });
  await untilDraft(owner, take, "failed");
  expect(requestsAbout(customer)).toHaveLength(6);

  const flaky = await shop("recovers-from-503");
  await teach(flaky, "Jay " + randomUUID());
  await untilDraft(flaky.owner, flaky.take, "ready");
});

it("says why there is no draft when the model or the budget is gone", async () => {
  const place = await quietShop();
  const { owner, take, workspaceId } = place;
  await setBudget(owner, workspaceId, { unit: "usd", amount: 0.0001 });
  await teach(place);
  await expect(untilDraft(owner, take, "failed")).resolves.toMatchObject({
    problem: usedUp(),
  });
  await setBudget(owner, workspaceId, null);
  await setPersonBudget(owner, workspaceId, owner, { unit: "usd", amount: 0.0001 });
  await owner.ask(endpoints.retryDraft, take, null);
  await expect(untilDraft(owner, take, "failed")).resolves.toMatchObject({
    problem: usedUpBy(owner),
  });
  await setPersonBudget(owner, workspaceId, owner, null);
  const { connectionId, model: name } = await providerModel(owner, take);
  await owner.ask(endpoints.removeModel, { workspaceId, connectionId }, { name });
  await owner.ask(endpoints.retryDraft, take, null);
  await expect(untilDraft(owner, take, "failed")).resolves.toMatchObject({
    problem: "model_removed",
  });
});

it("does not use the key of the company for what someone showed in a thread on a device", async () => {
  const place = await quietShop();
  const { owner, take, thread, workspaceId, before } = place;
  const { origin } = await listen();
  const device = await bareDevice(owner, workspaceId, { origin, model: "bare" });
  await device.dial();
  await vi.waitFor(async () => {
    const { devices } = await owner.ask(endpoints.modelChoices, { workspaceId }, null);
    expect(devices).toHaveLength(1);
  });
  await unrestricted((tx) =>
    tx.conversation.updateMany({
      where: { id: thread.conversationId },
      data: { connectionId: null, deviceId: device.requestId, harness: "scripted", model: "bare" },
    }),
  );
  const customer = "Jay " + randomUUID();
  await teach(place, customer);
  const refused = { draft: { state: "failed", problem: "on_device" } };
  // At once, so nothing is left that a model of the workspace could still take.
  expect(await owner.ask(endpoints.recording, take, null)).toMatchObject(refused);
  expect(await owner.ask(endpoints.retryDraft, take, null)).toMatchObject(refused);
  await unrestricted((tx) =>
    tx.recording.updateMany({ where: { id: take.recordingId }, data: { question: "For whom?" } }),
  );
  expect(await owner.ask(endpoints.answerDraft, take, { answer: "Jay" })).toMatchObject(refused);
  const jobs = await unrestricted(
    (tx) => tx.$queryRaw<Array<unknown>>`
      SELECT 1 FROM pgboss.job WHERE name = 'drafts' AND data->>'recordingId' = ${take.recordingId}`,
  );
  expect(jobs).toEqual([]);
  expect(requestsAbout(customer)).toHaveLength(0);
  await expect(tokensUsed(workspaceId)).resolves.toBe(before);
});

it("ends the request and keeps nothing when its person discards the recording", async () => {
  const place = await quietShop();
  const { owner, take } = place;
  const customer = "Jay " + randomUUID();
  const held = holdRequest(customer);
  await teach(place, customer);
  await held;
  await owner.ask(endpoints.discardRecording, take, null);
  await vi.waitFor(() => expect(requestsAbout(customer)).toMatchObject([{ isCancelled: true }]), {
    timeout: 10_000,
  });
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);
});

it("can be written again after its person lost the agent and got it back", async () => {
  const { owner, computer, workspaceId, agentId } = await shop();
  const alex = await person("Alex");
  await join(owner, workspaceId, alex);
  const share = () =>
    owner.ask(endpoints.shareAgent, { workspaceId, agentId }, { userIds: [alex.id] });
  await share();
  await giveComputer({ workspaceId, agentId, userId: alex.id }, computer.port);
  const thread = await askNew(alex, workspaceId, "Begin", agentId);
  await untilRun(alex, thread, "complete");
  const take = { ...thread, recordingId: randomUUID() };
  const customer = "Jay " + randomUUID();
  const held = holdRequest(customer);
  await teach({ owner: alex, computer, take }, customer);
  await held;
  await owner.ask(endpoints.stopSharingAgent, { workspaceId, agentId, userId: alex.id }, null);
  await vi.waitFor(() => expect(requestsAbout(customer)).toMatchObject([{ isCancelled: true }]), {
    timeout: 10_000,
  });
  expect((await alex.call(endpoints.recording, take, null)).status).toBe(404);
  await share();
  await vi.waitFor(async () => {
    const { draft } = await alex.ask(endpoints.recording, take, null);
    expect(draft).toEqual({ state: "failed", problem: "model_failed" });
  });
  await alex.ask(endpoints.retryDraft, take, null);
  await untilDraft(alex, take, "ready");
});

it("drops what comes back for an attempt that is over", async () => {
  const place = await quietShop();
  const { owner, take } = place;
  const customer = "Jay " + randomUUID();
  modelServer.holdNext(
    ({ messages }) => JSON.stringify(messages).includes(customer),
    async () => {
      const newer = { data: { drafting: randomUUID() }, where: { id: take.recordingId } };
      await unrestricted((tx) => tx.recording.updateMany(newer));
    },
  );
  await teach(place, customer);
  await vi.waitFor(() => expect(requestsAbout(customer)).toHaveLength(1), { timeout: 10_000 });
  await sleep(1000);
  const { draft } = await owner.ask(endpoints.recording, take, null);
  expect(draft).toEqual({ state: "writing" });
});

it("becomes a skill and deletes the recording, once when the request is repeated", async () => {
  const place = await quietShop();
  const { owner, take, workspaceId } = place;
  await teach(place);
  await untilDraft(owner, take, "ready");
  // Larger than any other request may be.
  const file = { path: "a.md", content: btoa("A".repeat(600_000)), isExecutable: false };
  const input = { ...skill(), files: [file] };
  const saved = await owner.ask(endpoints.saveDraft, take, input);
  expect(saved).toMatchObject({
    id: input.skillId,
    name: "send-order",
    isMine: true,
    source: { kind: "written" },
    newest: { body: "1. Send it.", files: [{ path: "a.md" }] },
  });
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);
  await expect(owner.ask(endpoints.saveDraft, take, input)).resolves.toEqual(saved);
  const other = await owner.call(endpoints.saveDraft, take, { ...input, body: "2. Wait." });
  expect(await other.json()).toEqual({ error: "already_created" });
  await expect(owner.ask(endpoints.skills, { workspaceId }, null)).resolves.toHaveLength(1);
});

it("stays with its recording when the skill cannot be added", async () => {
  const place = await quietShop();
  const { owner, take, workspaceId } = place;
  const { skillId, ...taken } = skill();
  await owner.ask(endpoints.createSkill, { workspaceId, skillId }, taken);
  await teach(place);
  await untilDraft(owner, take, "ready");
  const saved = await owner.call(endpoints.saveDraft, take, skill());
  expect(await saved.json()).toEqual({ error: "skill_exists" });
  await untilDraft(owner, take, "ready");
});

it("lets nobody else answer, repeat or save it", async () => {
  const place = await quietShop();
  const { owner, take, workspaceId } = place;
  const other = await person("Alex");
  await join(owner, workspaceId, other);
  await teach(place, "Ask me");
  await untilDraft(owner, take, "asking");
  const answers = [
    await other.call(endpoints.answerDraft, take, { answer: "Mine" }),
    await other.call(endpoints.retryDraft, take, null),
    await other.call(endpoints.saveDraft, take, skill()),
  ];
  expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
  await untilDraft(owner, take, "asking");
});

it("puts only IDs into the queue", async () => {
  const place = await quietShop();
  const { owner, take } = place;
  await teach(place);
  await untilDraft(owner, take, "ready");
  const jobs = await unrestricted(
    (tx) => tx.$queryRaw<Array<{ data: object }>>`
      SELECT data FROM pgboss.job
      WHERE name = 'drafts' AND data->>'recordingId' = ${take.recordingId}`,
  );
  expect(jobs.map(({ data }) => Object.keys(data).toSorted())).toEqual([
    ["attempt", "recordingId", "userId", "workspaceId"],
  ]);
});
