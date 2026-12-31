import type { Conversation } from "@company/shared";
import { messagesOf } from "./messages.ts";
import { activityOf } from "./thread-text.ts";
import { turnsOf } from "./turns.ts";

export const mira = "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11";
export const jay = "bbbbbbbb-6f0c-4d0e-9d3b-0a4a3c1f7e11";
export const question = {
  position: 1,
  kind: "question" as const,
  for: null,
  delegateTo: null,
  text: "Why?",
  files: [],
  by: mira,
  skills: [],
};
export const search = {
  kind: "search" as const,
  query: "launch",
  found: 1,
  inSales: 0,
  inRoutines: 0,
};
type Draft = NonNullable<Conversation["run"]["draft"]>;
export const step = (position: number, reply: Partial<Pick<Draft, "text" | "lookups">>) => ({
  position,
  kind: "step" as const,
  text: "",
  lookups: [],
  ...reply,
});
export const first: Conversation["run"] = {
  id: "11111111-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  status: "running",
  claim: 1,
  waitsForDevice: false,
  reason: null,
  draft: null,
  used: null,
};
export const second = { ...first, id: "22222222-6f0c-4d0e-9d3b-0a4a3c1f7e11" };
export const conversation = (
  events: Conversation["events"],
  run: Partial<Conversation["run"]> = {},
): Conversation => ({
  id: "4d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  agent: {
    id: "5e2d1c4a-6f0c-4d0e-9d3b-0a4a3c1f7e11",
    name: "Helper",
    face: "🤖",
    kind: "private",
  },
  tasks: [],
  requests: [],
  shared: false,
  names: {},
  model: null,
  device: null,
  events,
  earlier: [],
  isLookingBack: false,
  run: { ...first, ...run },
});
export const threadOf = (it: Conversation) => turnsOf(it)[0];

export const at = (draft: Omit<Draft, "doing"> | null, doing: Draft["doing"] = null) =>
  activityOf(conversation([], { draft: draft && { ...draft, doing } }).run);

export const messages = (events: Parameters<typeof conversation>[0], run = {}) =>
  messagesOf(turnsOf(conversation(events, run)));
