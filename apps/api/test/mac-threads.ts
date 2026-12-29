import type { Conversation } from "@company/shared";
import { expect, vi } from "vite-plus/test";
import { read, stored } from "./harness.ts";
import type { Target } from "./harness.ts";
import type { MacDesk } from "./mac-desk.ts";

/** The names and ends of the cards, the oldest first. */
export const ends = async ({ cards }: Pick<MacDesk, "cards">, target: Target) =>
  (await cards(target)).map(({ title, state, mac }) => [title, state, mac]);
/** Waits until the run that a decision began is over. */
export const untilAnswer = (it: Pick<MacDesk, "mira">, target: Target, answer: string) =>
  vi.waitFor(
    async () => {
      const seen = await read(it.mira, target);
      expect([seen.run.status, textsOf(seen).at(-1)]).toEqual(["complete", answer]);
      return seen;
    },
    { timeout: 45_000, interval: 200 },
  );
export const textsOf = ({ events }: Pick<Conversation, "events">) =>
  events.flatMap((event) => (event.kind === "step" ? [event.text] : []));
export const eventsOf = async (target: Target, kind: string) =>
  (await stored(target.workspaceId)).log.filter(
    (event) => event.conversationId === target.conversationId && event.kind === kind,
  );
