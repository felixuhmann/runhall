import { THREAD_NAME_LENGTH } from "@company/shared";
import type { ActivityTarget, WorkThread } from "@company/shared";

/** What a thread can be the work on. */
export type WorkOn = { kind: "issue"; number: number } | ActivityTarget;

/** A thread that is the work on one of them, as its screen shows it. */
export type Work = WorkThread;

/** Where everyone in a thread has it. */
export type Place = "active" | "snoozed" | "settled";

/** How much of its first message names a thread without a title. */
export const NAME_LENGTH = THREAD_NAME_LENGTH;
/** A cut can halve a character, which PostgreSQL cannot store. */
export const nameFrom = (text: string) => text.slice(0, NAME_LENGTH).toWellFormed();
