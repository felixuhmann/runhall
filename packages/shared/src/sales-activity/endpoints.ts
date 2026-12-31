import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import {
  changeActivityInput,
  followSalesInput,
  logActivityInput,
  loggedActivity,
  readSalesInput,
} from "./activity.ts";

const activityPath = `${workspacePath}/activity/:activityId` as const;
const ofActivity = inWorkspace.extend({ activityId: id });

export const salesActivity = {
  /**
   * Writes a comment, or a call, meeting or email that took place, about a company or a deal. Gives
   * the first entry for a repeated request and for an email with a Message-ID that is there already.
   * Answers `not_found` when what it is about is gone or the comment it answers was deleted,
   * `already_created` when someone else used the ID, and `invalid` for a reply to a reply, a day to
   * come, a contact who is not there or a name of someone who is no member.
   */
  log: {
    method: "POST",
    path: `${workspacePath}/activity`,
    param: inWorkspace,
    json: logActivityInput,
    response: loggedActivity,
  },
  /** Only for its author. It is no news for anybody. */
  change: {
    method: "PATCH",
    path: activityPath,
    param: ofActivity,
    json: changeActivityInput,
    response: nothing,
  },
  /** Only for its author. Its replies stay. */
  delete: { method: "DELETE", path: activityPath, param: ofActivity, response: nothing },
  follow: {
    method: "PUT",
    path: `${workspacePath}/activity/following`,
    param: inWorkspace,
    json: followSalesInput,
    response: nothing,
  },
  /** Seeing it once clears the news on every device of the caller. */
  markRead: {
    method: "POST",
    path: `${workspacePath}/activity/read`,
    param: inWorkspace,
    json: readSalesInput,
    response: nothing,
  },
} as const satisfies Contracts;
