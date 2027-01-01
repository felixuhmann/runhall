import type { RequestCard } from "@company/shared";

export const mira = { id: "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Mira" };
export const task = "4d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11";
export const top = "5d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11";
/** An open card for a call, asked in a task below another thread. */
export const card = (part: Partial<RequestCard> = {}): RequestCard => ({
  id: "11111111-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  kind: "approval",
  conversationId: task,
  threads: [
    { conversationId: task, step: 2 },
    { conversationId: top, step: 7 },
  ],
  agent: { id: task, name: "Research", face: "📊" },
  tool: "Hand work to agents",
  title: "Hand over a task",
  asked: null,
  since: "2026-12-26T10:00:00.000Z",
  state: "open",
  by: null,
  at: null,
  answers: null,
  allowance: null,
  isStillAllowed: false,
  routine: null,
  connected: null,
  mac: null,
  canAllowAlways: true,
  asksEachTime: false,
  isPublic: true,
  reason: null,
  result: null,
  isDone: null,
  ...part,
});
/** The same card after Mira decided. */
export const decided = (part: Partial<RequestCard>) =>
  card({ by: mira, at: "2026-12-26T10:01:00.000Z", ...part });
