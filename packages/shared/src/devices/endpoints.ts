import { z } from "zod";
import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { planUsage, planUsageInput } from "../models/plan-usage.ts";
import { id } from "../primitives.ts";
import { devices as deviceList } from "./device.ts";
import {
  allowDeviceInput,
  deviceRequestInput,
  deviceRequestMade,
  deviceRequestPreview,
  deviceState,
} from "./pairing.ts";

const deviceRequestPath = "/api/device-requests/:requestId";
const ofDevice = inWorkspace.extend({ deviceId: id });
const ofRequest = z.object({ requestId: id });

export const devices = {
  /** What the caller used of their own plans on their computers. No company pays for it. */
  readPlanUsage: {
    method: "POST",
    path: `${workspacePath}/plan-usage`,
    param: inWorkspace,
    json: planUsageInput,
    response: planUsage,
  },

  /** A computer asks to be connected. Works signed out. The code is only in this answer. */
  request: {
    method: "POST",
    path: "/api/device-requests",
    json: deviceRequestInput,
    response: deviceRequestMade,
  },
  /** For whoever opened the link. `not_found` once it was used, refused, guessed at or too old. */
  readRequest: {
    method: "GET",
    path: deviceRequestPath,
    param: ofRequest,
    response: deviceRequestPreview,
  },
  refuse: { method: "DELETE", path: deviceRequestPath, param: ofRequest, response: nothing },
  /**
   * Makes the computer a device of the caller, once. `wrong_code` says how many tries are left, and
   * `wrong_account` that someone else is signed in than the page showed.
   */
  allow: {
    method: "POST",
    path: `${workspacePath}/devices`,
    param: inWorkspace,
    json: allowDeviceInput,
    response: nothing,
  },
  /** Only the caller’s own. Nobody else learns that they are there. */
  list: {
    method: "GET",
    path: `${workspacePath}/devices`,
    param: inWorkspace,
    response: deviceList,
  },
  /** Has it report again. Until it has, `readPlanUsage` says that it is reading. */
  refresh: {
    method: "POST",
    path: `${workspacePath}/devices/:deviceId/refresh`,
    param: ofDevice,
    response: nothing,
  },
  /** Ends its connection, and the runner removes itself from the computer. */
  disconnect: {
    method: "DELETE",
    path: `${workspacePath}/devices/:deviceId`,
    param: ofDevice,
    response: nothing,
  },
  /** The computer asks this and the next one with its key instead of a session. */
  readState: { method: "GET", path: "/api/device/state", response: deviceState },
  /** The WebSocket of a device. Its messages are `toDevice` and `fromDevice`. */
  connect: { method: "GET", path: "/api/device/connection" },
} as const satisfies Contracts;
