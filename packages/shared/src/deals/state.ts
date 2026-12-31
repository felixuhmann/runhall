import { z } from "zod";
import { customerName } from "../names.ts";

/** Won and lost are the two ends of a deal. It keeps the stage that it had. */
export const dealState = z.enum(["open", "won", "lost"]);
export type DealState = z.infer<typeof dealState>;
export const dealStateName: Record<DealState, string> = { open: "Open", won: "Won", lost: "Lost" };

export const lostReason = z.enum([
  "price",
  "timing",
  "competitor",
  "no_need",
  "no_answer",
  "other",
]);
export type LostReason = z.infer<typeof lostReason>;
export const lostReasonName: Record<LostReason, string> = {
  price: "Too expensive",
  timing: "Bad timing",
  competitor: "Chose someone else",
  no_need: "No need",
  no_answer: "No answer",
  other: "Other",
};

/** A deal behind a project. */
export const projectDeal = customerName.extend({
  state: dealState,
  once: z.int().nullable(),
  monthly: z.int().nullable(),
});
export type ProjectDeal = z.infer<typeof projectDeal>;

export const dealSource = z.enum([
  "referral",
  "existing_customer",
  "inbound",
  "outreach",
  "event",
  "other",
]);
export type DealSource = z.infer<typeof dealSource>;
export const dealSourceName: Record<DealSource, string> = {
  referral: "Referral",
  existing_customer: "Existing customer",
  inbound: "Inbound",
  outreach: "Outreach",
  event: "Event",
  other: "Other",
};
