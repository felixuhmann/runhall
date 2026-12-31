import type { ProblemCode } from "@company/shared";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { routePath } from "hono/route";
import { z } from "zod";
import { logFailure } from "../failure-log.ts";
import { isProblem, Problem } from "../problem.ts";
import { isWrongAnswer } from "./answer.ts";

const statuses = {
  invalid: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  already_member: 409,
  owner_must_stay: 409,
  seats_full: 409,
  role_exists: 409,
  role_held: 409,
  label_exists: 409,
  stage_exists: 409,
  field_exists: 409,
  choice_exists: 409,
  stage_in_use: 409,
  company_in_trash: 409,
  not_a_reader: 409,
  still_working: 409,
  already_running: 409,
  nothing_left: 409,
  routine_refused: 422,
  not_finished: 409,
  request_open: 409,
  page_loop: 409,
  issue_loop: 409,
  customer_given: 409,
  two_customers: 409,
  deal_closed: 409,
  wrong_account: 409,
  mail_failed: 502,
  invite_only: 403,
  already_registered: 409,
  already_created: 409,
  already_known: 409,
  changed_elsewhere: 409,
  too_many_emails: 429,
  key_required: 409,
  connections_full: 409,
  models_full: 409,
  no_model: 409,
  model_removed: 409,
  device_in_shared: 422,
  budget_used_up: 409,
  weekly_budget_used_up: 409,
  server_unavailable: 502,
  sign_in_failed: 422,
  model_failed: 502,
  skill_exists: 409,
  skill_gone: 409,
  skill_pinned: 409,
  skill_refused: 422,
  file_unreadable: 422,
  file_too_large: 413,
  file_gone: 409,
  computer_unavailable: 502,
  already_recording: 409,
  recording_gone: 409,
  nothing_recorded: 409,
  wrong_code: 422,
  too_many_requests: 429,
} as const satisfies Record<ProblemCode, number>;

/** What Hono throws when only the address of a request does not fit its contract. */
const wrongAddress = z.object({
  issues: z.array(z.object({ slot: z.literal("param") })).nonempty(),
});
/** Hono checks requests. Whatever else fails is a mistake of ours. */
const problemOf = (error: Error) =>
  error instanceof HTTPException && error.status < 500
    ? new Problem(wrongAddress.safeParse(error.cause).success ? "not_found" : "invalid")
    : error;

export const onError: ErrorHandler = (thrown, c) => {
  const error = problemOf(thrown);
  const what = c.req.method + " " + routePath(c, -1) + " failed";
  if (isWrongAnswer(error)) {
    logFailure(`${what}. The answer is wrong at ${error.places.join(", ")}`, error);
    return c.body(null, 500);
  }
  if (!isProblem(error)) {
    logFailure(what, error);
    return c.body(null, 500);
  }
  if (error.cause) {
    logFailure(what, error.cause);
  }
  const {
    code,
    agents,
    people,
    requests,
    detail,
    field,
    provider,
    blocked,
    triesLeft,
    known,
    clash,
  } = error;
  return c.json(
    {
      error: code,
      ...(agents && { agents }),
      ...(people && { people }),
      ...(requests && { requests }),
      ...(detail && { detail }),
      ...(field && { field }),
      ...(provider && { provider }),
      ...(blocked && { blocked }),
      ...(triesLeft !== undefined && { triesLeft }),
      ...(known && { known }),
      ...(clash && { clash }),
    },
    statuses[code],
  );
};
