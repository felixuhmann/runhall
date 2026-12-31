import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { workspaceSummary } from "../workspaces/workspace.ts";
import {
  installation,
  inviteeInput,
  joinInput,
  joinPreview,
  me,
  signUpPolicy,
  timeZoneInput,
} from "./account.ts";
const ofUser = inWorkspace.extend({ userId: id });

export const accounts = {
  me: { method: "GET", path: "/api/me", response: me },
  /** Every browser says where it is, so that agents know what time it is for the person. */
  setTimeZone: { method: "PUT", path: "/api/me/time-zone", json: timeZoneInput, response: nothing },

  /** Works signed out. */
  signUpPolicy: { method: "GET", path: "/api/sign-ups", response: signUpPolicy },
  editInstallation: {
    method: "PATCH",
    path: "/api/installation",
    json: installation,
    response: installation,
  },
  /** Emails the member a link to choose a new password. The caller never sees it. */
  sendPasswordReset: {
    method: "POST",
    path: `${workspacePath}/members/:userId/password-reset`,
    param: ofUser,
    response: nothing,
  },

  /** Works signed out. The token travels in the body to stay out of server logs. */
  previewInvitation: {
    method: "POST",
    path: "/api/join/preview",
    json: joinInput,
    response: joinPreview,
  },
  /**
   * Creates an account for the invited address, whoever may sign up otherwise. Works signed out and
   * signs nobody in. The emailed token already proves the address.
   */
  signUpInvited: {
    method: "POST",
    path: "/api/join/sign-up",
    json: inviteeInput,
    response: nothing,
  },
  /** Repeating this after joining succeeds and changes nothing. */
  acceptInvitation: {
    method: "POST",
    path: "/api/join",
    json: joinInput,
    response: workspaceSummary,
  },
} as const satisfies Contracts;
