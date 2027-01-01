import type { Conversation, DeviceModel, PauseReason } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import type { ModelSource } from "@/features/models/model/sources";
import { conversation, first, mira, question } from "./conversations.fixtures.ts";
import { modelOfNewThread, modelOfThread, usesPlan } from "./thread-model.ts";

const paid = { connectionId: "endpoint", model: "large" };
const other = { connectionId: "endpoint", model: "small" };
const own: DeviceModel = { deviceId: "laptop", harness: "codex", model: "gpt" };
const source = (id: string, models: ModelSource["models"]): ModelSource => ({
  id,
  name: id,
  note: null,
  models,
  titles: new Map(),
});
const workspaceModels = source("endpoint", [paid, other]);
const laptop = source("laptop/codex", [own]);
const offered = [workspaceModels, laptop];

const thread = (
  run: Partial<Conversation["run"]>,
  more: Partial<Conversation> = {},
): Conversation => ({
  ...conversation([question], { status: "complete", ...run }),
  model: paid,
  ...more,
});
const onLaptop = { model: own, device: "Laptop" };
const paused = (reason: PauseReason) => ({ status: "paused" as const, reason });
const signedOut: PauseReason = {
  kind: "plan_failed",
  harness: "codex",
  because: "signed_out",
  device: "Laptop",
  resetsAt: null,
};
const wentOn: Conversation["events"][number] = {
  position: 2,
  kind: "company",
  runId: first.id,
  device: "Laptop",
  by: mira,
  model: "large",
};

const leaves = (run: Partial<Conversation["run"]>) =>
  modelOfThread(thread(run, onLaptop), offered).mayLeaveDevice;

describe("the model of a thread", () => {
  it("stays once the thread has one", () => {
    expect(modelOfThread(thread({}), offered)).toMatchObject({
      model: paid,
      mayPick: false,
      isGone: false,
      mayLeaveDevice: false,
    });
  });

  it("can be changed after a pause that is about it", () => {
    for (const [reason, mayPick] of [
      ["model_failed", true],
      ["too_long", true],
      ["repeated_call", false],
    ] as const) {
      expect(modelOfThread(thread(paused(reason)), offered)).toMatchObject({ mayPick });
    }
  });

  it("has to be picked when it is gone, which only a pause says by itself", () => {
    const none = { model: null };
    expect(modelOfThread(thread({}, none), offered)).toMatchObject({
      model: null,
      mayPick: true,
      isGone: true,
      isNoneLeft: false,
    });
    const removed = thread(paused("model_removed"), none);
    expect(modelOfThread(removed, offered).isGone).toBe(false);
    expect(modelOfThread(removed, [])).toMatchObject({ isGone: true, isNoneLeft: true });
  });

  it("is kept while nobody knows what is offered", () => {
    expect(modelOfThread(thread({}, onLaptop), undefined)).toMatchObject({
      model: own,
      sources: undefined,
      isGone: false,
      isNoneLeft: false,
    });
  });
});

describe("a thread on the computer of its person", () => {
  it("takes no model that the workspace would begin to pay for", () => {
    expect(modelOfThread(thread({}, onLaptop), offered).sources).toEqual([laptop]);
    expect(modelOfThread(thread({}), offered).sources).toEqual(offered);
  });

  it("can leave it while the work waits for it or a pause is about it", () => {
    expect(leaves({ status: "running" })).toBe(false);
    expect(leaves({ status: "running", waitsForDevice: true })).toBe(true);
    expect(leaves(paused("device_lost"))).toBe(true);
    expect(leaves(paused("repeated_call"))).toBe(false);
    expect(leaves({ status: "complete" })).toBe(false);
  });

  it("keeps its model while the computer is signed out, and its plan shows nothing", () => {
    const held = thread(paused(signedOut), onLaptop);
    expect(modelOfThread(held, [workspaceModels]).model).toEqual(own);
    expect(usesPlan(held, offered, own)).toBe(false);
    expect(usesPlan(thread({}, onLaptop), offered, own)).toBe(true);
    expect(usesPlan(thread({}), offered, paid)).toBe(false);
  });

  it("can go back once the work that went on without it has ended", () => {
    const back = { events: [question, wentOn] };
    expect(modelOfThread(thread({}, back), offered)).toMatchObject({
      mayPick: true,
      sources: [source("endpoint", [paid]), laptop],
    });
    expect(modelOfThread(thread({ status: "running" }, back), offered).mayPick).toBe(false);
  });
});

describe("the model of a first message", () => {
  const agent = { lastPicked: own, yours: { model: paid } };

  it("is the last one that the person picked, or else that of the agent", () => {
    expect(modelOfNewThread(agent, null, offered, false).model).toEqual(own);
    expect(modelOfNewThread(agent, null, [workspaceModels], false).model).toEqual(paid);
    expect(modelOfNewThread({ lastPicked: null, yours: null }, null, offered, false).model).toBe(
      null,
    );
  });

  it("leaves the computer of the person out of a shared thread", () => {
    expect(modelOfNewThread(agent, null, offered, true).model).toEqual(paid);
    expect(modelOfNewThread(agent, own, offered, true)).toEqual({ model: paid, kept: null });
    expect(modelOfNewThread(agent, other, offered, true)).toEqual({ model: other, kept: other });
  });

  it("takes no other one once the picked one is gone", () => {
    expect(modelOfNewThread(agent, own, [workspaceModels], false)).toEqual({
      model: null,
      kept: own,
    });
  });
});
