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
