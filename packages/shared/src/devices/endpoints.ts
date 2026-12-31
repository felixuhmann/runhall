import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { planUsage, planUsageInput } from "../models/plan-usage.ts";
import { devices } from "./device.ts";
import {
  allowDeviceInput,
  deviceRequestInput,
  deviceRequestMade,
  deviceRequestPreview,
  deviceState,
} from "./pairing.ts";

const deviceRequestPath = "/api/device-requests/:requestId";

export const devicesEndpoints = {
  /** What the caller used of their own plans on their computers. No company pays for it. */
  planUsage: {
    method: "POST",
    path: `${workspacePath}/plan-usage`,
    input: planUsageInput,
    output: planUsage,
  },

  /** A computer asks to be connected. Works signed out. The code is only in this answer. */
  requestDevice: {
    method: "POST",
    path: "/api/device-requests",
    input: deviceRequestInput,
    output: deviceRequestMade,
  },
  /** For whoever opened the link. `not_found` once it was used, refused, guessed at or too old. */
  deviceRequest: {
    method: "GET",
    path: deviceRequestPath,
    input: nothing,
    output: deviceRequestPreview,
  },
  refuseDevice: { method: "DELETE", path: deviceRequestPath, input: nothing, output: nothing },
  /**
   * Makes the computer a device of the caller, once. `wrong_code` says how many tries are left, and
   * `wrong_account` that someone else is signed in than the page showed.
   */
  allowDevice: {
    method: "POST",
    path: `${workspacePath}/devices`,
    input: allowDeviceInput,
    output: nothing,
  },
  /** Only the caller’s own. Nobody else learns that they are there. */
  devices: { method: "GET", path: `${workspacePath}/devices`, input: nothing, output: devices },
  /** Has it report again. Until it has, `planUsage` says that it is reading. */
  refreshDevice: {
    method: "POST",
    path: `${workspacePath}/devices/:deviceId/refresh`,
    input: nothing,
    output: nothing,
  },
  /** Ends its connection, and the runner removes itself from the computer. */
  disconnectDevice: {
    method: "DELETE",
    path: `${workspacePath}/devices/:deviceId`,
    input: nothing,
    output: nothing,
  },
  /** The computer asks this and the next one with its key instead of a session. */
  deviceState: {
    method: "GET",
    path: "/api/device/state",
    input: nothing,
    output: deviceState,
  },
  /** The WebSocket of a device. Its messages are `toDevice` and `fromDevice`. */
  deviceConnection: {
    method: "GET",
    path: "/api/device/connection",
    input: nothing,
    output: z.unknown(),
  },
} as const satisfies Endpoints;
