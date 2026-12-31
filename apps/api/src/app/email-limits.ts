import type { Context } from "hono";
import { rateLimiter } from "hono-rate-limiter";
import { Problem } from "../platform/problem.ts";
import type { AppEnv } from "./handler.ts";

type KeyOf = (c: Context<AppEnv, string>) => Promise<string> | string;

/** Counts are kept in this process. */
const emailLimit = (limit: number, keyOf: KeyOf) =>
  rateLimiter<AppEnv>({
    windowMs: 60 * 60 * 1000,
    limit,
    keyGenerator: keyOf,
    skip: (c) => !c.var.hasLimits,
    skipFailedRequests: true,
    handler: () => {
      throw new Problem("too_many_emails");
    },
  });
const perSender = emailLimit(30, (c) => c.var.actor.id);

/**
 * For a request that emails someone else. `recipient` names that person in any stable way. It runs
 * before the request is checked, so it also gets one that will be refused.
 */
export const emailLimits = (recipient: KeyOf) => [
  perSender,
  emailLimit(5, async (c) => c.var.actor.id + " " + (await recipient(c)).toLowerCase()),
];
