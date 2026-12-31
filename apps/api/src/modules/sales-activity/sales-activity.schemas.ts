import { salesRef } from "@company/shared";
import { z } from "zod";

const toldLine = z.object({
  /** Only of what someone wrote. */
  id: z.string().optional(),
  at: z.string(),
  by: z.string(),
  what: z.string(),
  /** When a call, meeting or email took place. */
  day: z.string().optional(),
  text: z.string().optional(),
  /** The comment that it answers. */
  replyTo: z.string().optional(),
  /** Only when it is about something else than what was read. */
  about: salesRef.optional(),
});
export type ToldLine = z.infer<typeof toldLine>;
export const toldActivity = {
  /** The newest first. */
  activity: z.array(toldLine),
  moreActivity: z.string().optional(),
};
export const olderActivity = z.int().min(0).optional();
