import type { ModelChoices } from "@company/shared";
import { expect, it } from "vite-plus/test";
import {
  matching,
  nameOfSource,
  offeredNow,
  sourcesOf,
  startingModel,
  stillOffered,
  usesChatGpt,
  withoutDevices,
  withoutNewCosts,
} from "./sources.ts";

const choices: ModelChoices = {
  endpoints: [
    { id: "router", name: "OpenRouter", models: ["claude-opus", "gemini-flash"] },
    { id: "own", name: "Our server", models: ["claude-opus"] },
  ],
  devices: [
    {
      id: "mac",
      name: "Studio",
      isOnline: true,
      harnesses: [
        {
          harness: "claude",
          state: "ready",
          pays: "plan",
          plan: "Max",
          limits: null,
          models: [{ name: "opus", title: "Opus 5", contextWindow: null }],
        },
        {
          harness: "codex",
          state: "ready",
          pays: "plan",
          plan: null,
          limits: null,
          models: [],
        },
      ],
    },
  ],
  isWaiting: false,
  default: null,
};
const all = sourcesOf(choices, false);
const onRouter = { connectionId: "router", model: "claude-opus" };
const onMac = { deviceId: "mac", harness: "claude" as const, model: "opus" };
const codexOnMac = { deviceId: "mac", harness: "codex" as const, model: "gpt" };

it("offers the computers of a person only where nobody else reads", () => {
  expect(all.map(({ id }) => id)).toEqual(["router", "own", "mac/claude", "mac/codex"]);
  expect(sourcesOf(choices, true).map(({ id }) => id)).toEqual(["router", "own"]);
  expect(withoutDevices(choices, true)).toContain("only in Only me threads");
  expect(withoutDevices(choices, false)).toBeUndefined();
  expect(withoutDevices({ ...choices, devices: [] }, true)).toBeUndefined();
});

it("says that a computer is offline before anything else", () => {
  const devices = choices.devices.map((device) => ({ ...device, isOnline: false }));
  const notes = sourcesOf({ ...choices, devices }, false).map(({ note }) => note);
  expect(notes).toEqual([null, null, ...Array(2).fill("Offline. Work waits until it is back.")]);
});

const found = (query: string) =>
  matching(all, query).map(({ id, models }) => [id, ...models.map(({ model }) => model)]);

it("searches in the names of sources, models and titles", () => {
  expect(found(" OPUS ")).toEqual([
    ["router", "claude-opus"],
    ["own", "claude-opus"],
    ["mac/claude", "opus"],
  ]);
  expect(found("router")).toEqual([["router", "claude-opus", "gemini-flash"]]);
  expect(found("opus 5")).toEqual([["mac/claude", "opus"]]);
  expect(found("nothing")).toEqual([]);
});

it("keeps a source without models until someone searches, because its note says why", () => {
  expect(matching(all, " ")).toEqual(all);
  expect(matching(all, "gemini").map(({ id }) => id)).toEqual(["router"]);
});

it("leaves out what the workspace would begin to pay for", () => {
  const left = withoutNewCosts(all, onRouter);
  expect(left.map(({ id, models }) => [id, models.length])).toEqual([
    ["router", 1],
    ["mac/claude", 1],
    ["mac/codex", 0],
  ]);
});

it("starts a new agent with the default, or with the only model there is", () => {
  expect(startingModel(undefined)).toBeNull();
  expect(startingModel(choices)).toBeNull();
  expect(startingModel({ ...choices, default: onRouter })).toEqual(onRouter);
  const single = { ...choices, endpoints: [{ id: "own", name: "Ours", models: ["claude"] }] };
  expect(startingModel(single)).toEqual({ connectionId: "own", model: "claude" });
});

it("forgets a model that its computer no longer offers", () => {
  const gone = { ...onMac, model: "sonnet" };
  expect(offeredNow(all, onMac)).toEqual(onMac);
  expect(offeredNow(all, gone)).toBeNull();
  expect(offeredNow(undefined, gone)).toEqual(gone);
  expect(offeredNow(all, { ...onRouter, model: "removed" })).not.toBeNull();
  expect(stillOffered(all, gone)).toBeNull();
  // Its computer has no list now, so nobody knows.
  expect(stillOffered(all, codexOnMac)).toEqual(codexOnMac);
});

it("names the source only when there are several", () => {
  expect(nameOfSource(all, onRouter)).toBe("claude-opus · OpenRouter");
  expect(nameOfSource(all, onMac)).toBe("Opus 5 · Studio · Claude");
  expect(nameOfSource(all.slice(0, 1), onRouter)).toBe("claude-opus");
  expect(nameOfSource(all, { ...onRouter, model: "removed" })).toBe("removed");
});

it("knows when a plan of ChatGPT pays", () => {
  expect(usesChatGpt(all, codexOnMac)).toBe(true);
  expect(usesChatGpt(all, { ...codexOnMac, deviceId: "other" })).toBe(false);
  expect(usesChatGpt(all, onMac)).toBe(false);
  expect(usesChatGpt(undefined, codexOnMac)).toBe(false);
});
