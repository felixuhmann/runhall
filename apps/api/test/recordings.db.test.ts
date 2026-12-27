import { randomUUID } from "node:crypto";
import type { RecordedAction } from "@company/computer";
import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { agentWithComputer, controlServer, giveComputer } from "./control-server.ts";
import { askNew, DAY, found, join, person, pickModel, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

const url = "https://shop.example/order";
const field = { role: "textbox", name: "Name" };
const actions: Array<RecordedAction> = [
  { kind: "navigate", url },
  { kind: "navigate", url },
  { kind: "type", url, target: field, value: "Jay" },
  { kind: "type", url, target: { role: "input", name: "Password" }, value: null },
  { kind: "click", url, target: { role: "button", name: "Send order" } },
];

const left = (id: string) => unrestricted((tx) => tx.recording.count({ where: { id } }));

async function setUp() {
  const owner = await person("Mira");
  const computer = await controlServer();
  computer.show(actions, "Order sent");
  const { workspaceId, agentId } = await agentWithComputer(owner, computer);
  const thread = await askNew(owner, workspaceId, "Begin", agentId);
  const recordingId = randomUUID();
  return { owner, computer, workspaceId, agentId, thread, take: { ...thread, recordingId } };
}

const publicThread = async (owner: Person, workspaceId: string, port: number) => {
  const agentId = randomUUID();
  await owner.ask(
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Helpdesk",
      face: "🛟",
      instructions: "Help.",
      model: await pickModel(owner, workspaceId, "follows"),
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  await giveComputer({ workspaceId, agentId, userId: null }, port);
  const conversationId = randomUUID();
  await owner.ask(
    endpoints.ask,
    { workspaceId, conversationId },
    { agentId, shared: true, question: "Start", files: [], skills: [] },
  );
  return { workspaceId, conversationId };
};

it("records what someone shows and keeps it as words after Done", async () => {
  const { owner, computer, take, thread } = await setUp();
  expect(await owner.ask(endpoints.startRecording, take, null)).toMatchObject({
    driver: { isYou: true },
    recording: { id: take.recordingId, actions: actions.length, isOver: false },
  });
  await expect(left(take.recordingId)).resolves.toBe(0);

  const done = await owner.ask(endpoints.finishRecording, take, null);
  expect(done.actions.map(({ text }) => text)).toEqual([
    "Open " + url,
    "Type “Jay” into the field “Name”",
    "Type something hidden into the field “Password”",
    "Click the button “Send order”",
  ]);
  expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({
    driver: null,
    recording: null,
  });
  expect(computer.recording()).toBeNull();

  // The computer has forgotten it, so only the row can answer this.
  expect(await owner.ask(endpoints.finishRecording, take, null)).toEqual(done);
  expect(await owner.ask(endpoints.recordings, thread, null)).toMatchObject([
    { id: take.recordingId },
  ]);
  await owner.ask(endpoints.discardRecording, take, null);
  await owner.ask(endpoints.discardRecording, take, null);
  await expect(left(take.recordingId)).resolves.toBe(0);
  expect((await owner.call(endpoints.recording, take, null)).status).toBe(404);
});

it("leaves nothing behind after Cancel", async () => {
  const { owner, computer, take } = await setUp();
  await owner.ask(endpoints.startRecording, take, null);
  expect(await owner.ask(endpoints.cancelRecording, take, null)).toMatchObject({
    driver: null,
    recording: null,
  });
  expect(computer.recording()).toBeNull();
  await expect(left(take.recordingId)).resolves.toBe(0);
  const late = await owner.call(endpoints.finishRecording, take, null);
  expect(await late.json()).toEqual({ error: "recording_gone" });
});

it("can still finish a recording that ended because its person was away", async () => {
  const { owner, computer, take, thread } = await setUp();
  await owner.ask(endpoints.startRecording, take, null);
  computer.forgetDriver();
  expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({
    driver: null,
    recording: { isOver: true },
  });
  const { actions: lines } = await owner.ask(endpoints.finishRecording, take, null);
  expect(lines).toHaveLength(4);
});

it("ends without a trace when the computer goes away", async () => {
  const { owner, computer, take } = await setUp();
  await owner.ask(endpoints.startRecording, take, null);
  computer.close();
  const done = await owner.call(endpoints.finishRecording, take, null);
  expect(await done.json()).toEqual({ error: "computer_unavailable" });
  expect(await owner.ask(endpoints.cancelRecording, take, null)).toEqual({ state: "asleep" });
  await expect(left(take.recordingId)).resolves.toBe(0);
});

it("keeps nothing when nobody did anything", async () => {
  const { owner, computer, take, thread } = await setUp();
  computer.show([{ kind: "navigate", url }]);
  await owner.ask(endpoints.startRecording, take, null);
  const done = await owner.call(endpoints.finishRecording, take, null);
  expect(await done.json()).toEqual({ error: "nothing_recorded" });
  expect(computer.recording()).toBeNull();
  await expect(left(take.recordingId)).resolves.toBe(0);
  expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({ driver: null });
});

it("records one task at a time, in the thread where it began", async () => {
  const { owner, workspaceId, agentId, take, thread } = await setUp();
  const other = await askNew(owner, workspaceId, "Another", agentId);
  const second = { ...other, recordingId: randomUUID() };
  await owner.ask(endpoints.startRecording, take, null);
  const refused = await owner.call(endpoints.startRecording, second, null);
  expect(await refused.json()).toEqual({ error: "already_recording" });
  expect(await owner.ask(endpoints.desktop, other, null)).toMatchObject({ recording: null });
  const elsewhere = { ...take, conversationId: other.conversationId };
  expect((await owner.call(endpoints.finishRecording, elsewhere, null)).status).toBe(409);
  expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({
    recording: { id: take.recordingId, isOver: false },
  });
});

it("is only for whoever recorded it, also in a shared thread", async () => {
  const owner = await person("Mira");
  const other = await person("Alex");
  const workspaceId = await found(owner);
  await join(owner, workspaceId, other);
  const computer = await controlServer();
  computer.show(actions);
  const thread = await publicThread(owner, workspaceId, computer.port);
  const take = { ...thread, recordingId: randomUUID() };
  await owner.ask(endpoints.startRecording, take, null);

  // Alex sees who has the screen, and nothing about the recording.
  expect(await other.ask(endpoints.desktop, thread, null)).toMatchObject({
    driver: { name: "Mira", isYou: false },
    recording: null,
  });
  const alex = { ...take, recordingId: randomUUID() };
  expect(await other.ask(endpoints.startRecording, alex, null)).toMatchObject({
    driver: { name: "Mira", isYou: false },
    recording: null,
  });
  expect((await other.call(endpoints.finishRecording, take, null)).status).toBe(409);
  await other.ask(endpoints.cancelRecording, take, null);
  expect(computer.recording()).not.toBeNull();

  await owner.ask(endpoints.finishRecording, take, null);
  expect(await other.ask(endpoints.recordings, thread, null)).toEqual([]);
  expect((await other.call(endpoints.recording, take, null)).status).toBe(404);
  await other.ask(endpoints.discardRecording, take, null);
  await expect(left(take.recordingId)).resolves.toBe(1);
});

it("is gone after a day", async () => {
  const { owner, take, thread } = await setUp();
  await owner.ask(endpoints.startRecording, take, null);
  await owner.ask(endpoints.finishRecording, take, null);
  await unrestricted((tx) =>
    tx.recording.updateMany({
      where: { id: take.recordingId },
      data: { createdAt: new Date(Date.now() - DAY) },
    }),
  );
  expect((await owner.call(endpoints.recording, take, null)).status).toBe(404);
  expect(await owner.ask(endpoints.recordings, thread, null)).toEqual([]);
});
