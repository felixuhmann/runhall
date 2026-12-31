import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import {
  changeActivityInput,
  followSalesInput,
  logActivityInput,
  loggedActivity,
  readSalesInput,
} from "./activity.ts";

const activityPath = `${workspacePath}/activity/:activityId` as const;

export const salesActivityEndpoints = {
  /**
   * Writes a comment, or a call, meeting or email that took place, about a company or a deal. Gives
   * the first entry for a repeated request and for an email with a Message-ID that is there already.
   * Answers `not_found` when what it is about is gone or the comment it answers was deleted,
   * `already_created` when someone else used the ID, and `invalid` for a reply to a reply, a day to
   * come, a contact who is not there or a name of someone who is no member.
   */
  logActivity: {
    method: "POST",
    path: `${workspacePath}/activity`,
    input: logActivityInput,
    output: loggedActivity,
  },
  /** Only for its author. It is no news for anybody. */
  changeActivity: {
    method: "PATCH",
    path: activityPath,
    input: changeActivityInput,
    output: nothing,
  },
  /** Only for its author. Its replies stay. */
  deleteActivity: { method: "DELETE", path: activityPath, input: nothing, output: nothing },
  followSales: {
    method: "PUT",
    path: `${workspacePath}/activity/following`,
    input: followSalesInput,
    output: nothing,
  },
  /** Seeing it once clears the news on every device of the caller. */
  readSalesNews: {
    method: "POST",
    path: `${workspacePath}/activity/read`,
    input: readSalesInput,
    output: nothing,
  },
} as const satisfies Endpoints;
