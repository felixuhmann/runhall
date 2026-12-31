import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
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

export const accountsEndpoints = {
  me: { method: "GET", path: "/api/me", input: nothing, output: me },
  /** Every browser says where it is, so that agents know what time it is for the person. */
  setTimeZone: {
    method: "PUT",
    path: "/api/me/time-zone",
    input: timeZoneInput,
    output: nothing,
  },

  /** Works signed out. */
  signUpPolicy: { method: "GET", path: "/api/sign-ups", input: nothing, output: signUpPolicy },
  editInstallation: {
    method: "PATCH",
    path: "/api/installation",
    input: installation,
    output: installation,
  },
  /** Emails the member a link to choose a new password. The caller never sees it. */
  sendPasswordReset: {
    method: "POST",
    path: `${workspacePath}/members/:userId/password-reset`,
    input: nothing,
    output: nothing,
  },

  /** Works signed out. The token travels in the body to stay out of server logs. */
  previewInvitation: {
    method: "POST",
    path: "/api/join/preview",
    input: joinInput,
    output: joinPreview,
  },
  /**
   * Creates an account for the invited address, whoever may sign up otherwise. Works signed out and
   * signs nobody in. The emailed token already proves the address.
   */
  signUpInvited: {
    method: "POST",
    path: "/api/join/sign-up",
    input: inviteeInput,
    output: nothing,
  },
  /** Repeating this after joining succeeds and changes nothing. */
  acceptInvitation: {
    method: "POST",
    path: "/api/join",
    input: joinInput,
    output: workspaceSummary,
  },
} as const satisfies Endpoints;
