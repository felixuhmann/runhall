import { LEARNS_WITH } from "../learning/look-back.text.ts";
import { areSameReaders } from "../pages/pages.rules.ts";
import type { Selected } from "../pages/pages.rules.ts";

/** Null means everyone. */
export interface Plan {
  readers: Selected | null;
}

/**
 * Whether a call still reaches the people whom a person saw on its card. Ask again if not. Anything
 * else that changed on a page meanwhile is no reason to, because the call only does what the card says.
 */
export const isSamePlan = (approved: Plan, now: Plan) =>
  areSameReaders(approved.readers, now.readers);

/**
 * What these save can be read by everyone who can use a public agent. So in an Only me thread of one
 * they ask each time, whatever its settings say.
 */
export const asksEachTime: ReadonlySet<string> = new Set([...LEARNS_WITH, "change_own_settings"]);
