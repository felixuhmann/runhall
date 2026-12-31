import { z } from "zod";
import { customerRef } from "./names.ts";
import { id } from "./primitives.ts";

/**
 * Every expected failure. `not_found` is the same answer for a missing record, another workspace's
 * record and a workspace the caller does not belong to.
 */
const problemCode = z.enum([
  "invalid",
  "unauthenticated",
  "forbidden",
  "not_found",
  "already_member",
  "owner_must_stay",
  "seats_full",
  "role_exists",
  "role_held",
  "label_exists",
  "stage_exists",
  "stage_in_use",
  "field_exists",
  "choice_exists",
  "company_in_trash",
  "not_a_reader",
  "still_working",
  "already_running",
  "nothing_left",
  "routine_refused",
  "not_finished",
  "request_open",
  "page_loop",
  "issue_loop",
  "customer_given",
  "two_customers",
  "deal_closed",
  "wrong_account",
  "mail_failed",
  "invite_only",
  "already_registered",
  "already_created",
  "already_known",
  "changed_elsewhere",
  "too_many_emails",
  "key_required",
  "connections_full",
  "models_full",
  "no_model",
  "model_removed",
  "device_in_shared",
  "budget_used_up",
  "weekly_budget_used_up",
  "server_unavailable",
  "sign_in_failed",
  "model_failed",
  "skill_exists",
  "skill_gone",
  "skill_pinned",
  "skill_refused",
  "file_too_large",
  "file_gone",
  "file_unreadable",
  "computer_unavailable",
  "already_recording",
  "recording_gone",
  "nothing_recorded",
  "wrong_code",
  "too_many_requests",
]);
export type ProblemCode = z.infer<typeof problemCode>;
const ofCustomer = z.object({ name: z.string(), customer: z.string() });
/**
 * `agents` comes with `role_held` and names the agents that have the role, and with `still_working`
 * those that work in the thread. `people` comes with `not_a_reader` and names
 * the teammates who cannot open the thread that a note or a place as its owner is for, and with
 * `weekly_budget_used_up` the one who has nothing left this week. `requests`
 * comes with `request_open` and has the titles of the cards that wait for a person. `detail` comes
 * with `skill_refused` and says what is wrong with the folder or its source, and with
 * `file_unreadable` for a file to import. With `routine_refused` it says why a routine cannot be saved, and
 * `field` which of its settings has to change. `provider` comes with
 * `budget_used_up` and is the name of the one that has nothing left this month. `blocked` comes with a
 * refused `tasks.continue`: the paused thread that needs another model, and the name of its agent.
 * `triesLeft` comes with `wrong_code`. `known` comes with `already_known`: the company that has the
 * domain, or the contact that has the address. `clash` comes with `two_customers`: the project and
 * the deal that an issue cannot both have, each with its customer.
 */
export const problem = z.object({
  error: problemCode,
  agents: z.array(z.string()).optional(),
  people: z.array(z.string()).optional(),
  requests: z.array(z.string()).optional(),
  detail: z.string().optional(),
  field: z.string().optional(),
  provider: z.string().optional(),
  blocked: z.object({ conversationId: id, agent: z.string() }).optional(),
  triesLeft: z.int().optional(),
  known: customerRef.extend({ isTrashed: z.boolean() }).optional(),
  clash: z.object({ project: ofCustomer, deal: ofCustomer }).optional(),
});
export type Blocked = NonNullable<z.infer<typeof problem>["blocked"]>;
export type KnownCustomer = NonNullable<z.infer<typeof problem>["known"]>;
export type Clash = NonNullable<z.infer<typeof problem>["clash"]>;
