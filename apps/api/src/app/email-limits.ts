import type { Contract } from "@company/shared";
import { rateLimiter } from "hono-rate-limiter";
import { Problem } from "../platform/problem.ts";
import type { AppEnv, Given, Layer } from "./handler.ts";
import { readRequest } from "./handler.ts";

const emailLimit = (
  limit: number,
  keyOf: Parameters<typeof rateLimiter<AppEnv>>[0]["keyGenerator"],
) =>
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

/** The counts of one app, kept in this process. */
export const createEmailLimits = (): AppEnv["Variables"]["emailLimits"] => ({
  perSender: emailLimit(30, (c) => c.var.actor.id),
  perRecipient: emailLimit(5, (c) => c.var.recipient),
});

const limitSender: Layer = (c, next) => c.var.emailLimits.perSender(c, next);

/**
 * For a request that emails someone else. `recipient` names that person in any stable way. A request
 * that does not fit its contract is refused before it counts for them.
 */
export function emailLimits<C extends Contract>(
  contract: C,
  recipient: (given: Given<C>) => string,
) {
  const read = readRequest(contract, recipient);
  const limitRecipient: Layer = async (c, next) => {
    // Each way to send an email counts on its own.
    c.set("recipient", [contract.path, c.var.actor.id, (await read(c)).toLowerCase()].join(" "));
    return c.var.emailLimits.perRecipient(c, next);
  };
  return [limitSender, limitRecipient];
}
