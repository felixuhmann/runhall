import { THREAD_NAME_LENGTH } from "@company/shared";
import type { ActivityTarget } from "@company/shared";

/** One thread of a workspace. */
export interface Target {
  workspaceId: string;
  conversationId: string;
}

/** What a thread can be the work on. */
export type WorkOn = { kind: "issue"; number: number } | ActivityTarget;

/** Where everyone in a thread has it. */
export type Place = "active" | "snoozed" | "settled";

/** How the first message names a thread without a title. A cut can halve a character, which PostgreSQL cannot store. */
export const nameFrom = (text: string) => text.slice(0, THREAD_NAME_LENGTH).toWellFormed();
