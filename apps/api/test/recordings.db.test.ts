import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { controlServer } from "./control-server.ts";
import { askNew, DAY, found, join, person, unrestricted } from "./harness.ts";
import { ordering, publicThread, recordingsLeft, shop, url } from "./teaching.ts";

const actions = [...ordering().slice(0, 1), ...ordering()];

it("records what someone shows and keeps it as words after Done", async () => {
  const { owner, computer, take, thread } = await shop();
  computer.show(actions);
  expect(await owner.ask(endpoints.startRecording, take, null)).toMatchObject({
    driver: { isYou: true },
    recording: { id: take.recordingId, actions: actions.length, isOver: false },
  });
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);

  const done = await owner.ask(endpoints.finishRecording, take, null);
  expect(done.actions.map(({ text }) => text)).toEqual([
    "Open " + url,
    "Type “Jay” into the field “Customer”",
    "Type something hidden into the field “Password”",
    "Click the button “Send order”",
  ]);
  // No worker runs here.
  expect(done.draft).toEqual({ state: "writing" });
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
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);
  expect((await owner.call(endpoints.recording, take, null)).status).toBe(404);
});

it("leaves nothing behind after Cancel", async () => {
  const { owner, computer, take } = await shop();
  await owner.ask(endpoints.startRecording, take, null);
  expect(await owner.ask(endpoints.cancelRecording, take, null)).toMatchObject({
    driver: null,
    recording: null,
  });
  expect(computer.recording()).toBeNull();
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);
  const late = await owner.call(endpoints.finishRecording, take, null);
  expect(await late.json()).toEqual({ error: "recording_gone" });
});

it("can still finish a recording that ended because its person was away", async () => {
  const { owner, computer, take, thread } = await shop();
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
  const { owner, computer, take } = await shop();
  await owner.ask(endpoints.startRecording, take, null);
  computer.close();
  const done = await owner.call(endpoints.finishRecording, take, null);
  expect(await done.json()).toEqual({ error: "computer_unavailable" });
  expect(await owner.ask(endpoints.cancelRecording, take, null)).toEqual({ state: "asleep" });
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);
});

it("keeps nothing while a page hangs, and can be finished later or cancelled", async () => {
  const { owner, computer, take, thread } = await shop();
  computer.show(actions);
  await owner.ask(endpoints.startRecording, take, null);
  computer.hangPage(true);
  const refused = await owner.call(endpoints.finishRecording, take, null);
  expect(await refused.json()).toEqual({ error: "computer_unavailable" });
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);
  // Its person still has the screen, so that they can close the page.
  expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({
    driver: { isYou: true },
    recording: { id: take.recordingId, isOver: true },
  });
  computer.hangPage(false);
  const done = await owner.ask(endpoints.finishRecording, take, null);
  expect(done.actions).toHaveLength(4);

  const next = { ...take, recordingId: randomUUID() };
  await owner.ask(endpoints.startRecording, next, null);
  computer.hangPage(true);
  expect((await owner.call(endpoints.finishRecording, next, null)).status).toBe(502);
  expect(await owner.ask(endpoints.cancelRecording, next, null)).toMatchObject({
    driver: null,
    recording: null,
  });
  await expect(recordingsLeft(next.recordingId)).resolves.toBe(0);
});

it("keeps nothing when nobody did anything", async () => {
  const { owner, computer, take, thread } = await shop();
  computer.show([{ kind: "navigate", url }]);
  await owner.ask(endpoints.startRecording, take, null);
  const done = await owner.call(endpoints.finishRecording, take, null);
  expect(await done.json()).toEqual({ error: "nothing_recorded" });
  expect(computer.recording()).toBeNull();
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(0);
  expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({ driver: null });
});

it("records one task at a time, in the thread where it began", async () => {
  const { owner, workspaceId, agentId, take, thread } = await shop();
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

  // Mira finds what they recorded also after Alex has taken over, and leaves Alex the screen.
  await owner.ask(endpoints.handBack, thread, null);
  await other.ask(endpoints.takeOver, thread, null);
  expect(await owner.ask(endpoints.desktop, thread, null)).toMatchObject({
    driver: { name: "Alex", isYou: false },
    recording: { id: take.recordingId, isOver: true },
  });
  const refused = await other.call(endpoints.startRecording, alex, null);
  expect(await refused.json()).toEqual({ error: "already_recording" });
  await owner.ask(endpoints.finishRecording, take, null);
  expect(await other.ask(endpoints.desktop, thread, null)).toMatchObject({
    driver: { isYou: true },
    recording: null,
  });
  expect(await other.ask(endpoints.recordings, thread, null)).toEqual([]);
  expect((await other.call(endpoints.recording, take, null)).status).toBe(404);
  await other.ask(endpoints.discardRecording, take, null);
  await expect(recordingsLeft(take.recordingId)).resolves.toBe(1);
});

it("is gone after a day", async () => {
  const { owner, take, thread } = await shop();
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
