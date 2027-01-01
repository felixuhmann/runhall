import { isDeepStrictEqual } from "node:util";
import { requestContent } from "@company/shared";
import type { RequestContent } from "@company/shared";
import type { z } from "zod";
import { LEARNS_WITH } from "../learning/look-back.text.ts";
import { areSameReaders } from "../pages/pages.rules.ts";
import type { Selected } from "../pages/pages.rules.ts";
import { approvedPlan } from "./requests.schemas.ts";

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

type AnyPlan = Plan | { ids: Array<string> };

function isSame(approved: z.infer<typeof approvedPlan>, now: AnyPlan) {
  if ("ids" in approved || "ids" in now) {
    return isDeepStrictEqual(approved, now);
  }
  return isSamePlan(approved, now);
}

/** People decided about what they saw, so a call that would do something else by now does nothing. */
export const isAsShown = (
  card: { title: string; content: RequestContent; plan?: AnyPlan | undefined },
  shown: { title: string; content: unknown; plan: unknown },
) =>
  card.title === shown.title &&
  (!card.plan || isSame(approvedPlan.parse(shown.plan), card.plan)) &&
  isDeepStrictEqual(requestContent.parse(card.content), requestContent.parse(shown.content));

/**
 * What these save can be read by everyone who can use a public agent. So in an Only me thread of one
 * they ask each time, whatever its settings say.
 */
export const asksEachTime: ReadonlySet<string> = new Set([...LEARNS_WITH, "change_own_settings"]);
