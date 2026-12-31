import { setTimeout as sleep } from "node:timers/promises";

/** A page that hangs, for example in a dialog, never answers. */
export const within = <Result, Other>(
  answer: Promise<Result>,
  otherwise: Other,
  milliseconds = 2000,
) => Promise.race([answer.catch(() => otherwise), sleep(milliseconds, otherwise)]);
