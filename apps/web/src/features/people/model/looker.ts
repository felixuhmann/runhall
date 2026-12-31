import { todayIn } from "@company/shared";
import type { Looker, Me, Workspace } from "@company/shared";

/** The day is that of the last answer, so that an open list notices midnight. */
export const lookerAt = (
  me: Me,
  { timeZone }: Workspace,
  answeredAt: number,
): Pick<Looker, "me" | "today"> => ({
  me: me.user.id,
  today: todayIn(timeZone, new Date(answeredAt)),
});
