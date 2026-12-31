import type { SDKAssistantMessageError, SDKRateLimitInfo } from "@anthropic-ai/claude-agent-sdk";
import type { PlanFailure } from "@company/shared";
import { failed, refused as refusedBy } from "../harness.ts";
import type { HarnessFailure } from "../harness.ts";

export const refused = (reason: PlanFailure, resetsAt?: number) =>
  refusedBy("Claude Code", reason, resetsAt ? new Date(resetsAt * 1000).toISOString() : null);

/** Only this wording means it. Other errors about credits are about the plan itself. */
const isThirdParty = (text: string) =>
  /third-party apps now draw from your extra usage/iu.test(text);

/** What the limits of a plan mean for the turn. Null when it goes on. */
export function limitOf({ status, isUsingOverage, overageInUse, resetsAt }: SDKRateLimitInfo) {
  if (isUsingOverage || overageInUse) {
    return refused("extra_usage", resetsAt);
  }
  return status === "rejected" ? refused("limit", resetsAt) : null;
}

/** Why Claude Code gave up on a request. */
export function failureOf(error: SDKAssistantMessageError, text: string): HarnessFailure {
  if (isThirdParty(text)) {
    return refused("third_party");
  }
  switch (error) {
    case "authentication_failed":
    case "account_on_hold":
    case "verification_required":
    case "cloud_credential_error":
      return refused("signed_out");
    case "billing_error":
      return refused("limit");
    case "rate_limit":
    case "overloaded":
    case "server_error":
    case "unknown":
      return failed("retry", "Claude did not answer: " + error);
    case "oauth_org_not_allowed":
    case "invalid_request":
    case "model_not_found":
    case "max_output_tokens":
      return /too long/iu.test(text)
        ? failed("too_long", "The thread is too long for Claude")
        : failed("failed", "Claude refused the request: " + error);
  }
}

/**
 * What a refused request says last is less exact than its limit, unless it is the refusal as an app of
 * someone else.
 */
export const reasonOf = (before: HarnessFailure | null, now: HarnessFailure | null) =>
  now && (before?.part.kind !== "refused" || now.part.reason === "third_party") ? now : before;
