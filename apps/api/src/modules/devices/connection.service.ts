import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { isProblem } from "../../platform/problem.ts";
import type { DeviceOfKey } from "./devices.service.ts";

/**
 * From now on this connection counts for the device. Returns false when the device is gone, or its
 * person is no longer in the workspace.
 */
export async function claimDevice(
  { database }: Runtime,
  { workspaceId, userId, id }: DeviceOfKey,
  connection: string,
): Promise<boolean> {
  try {
    return await enter(database, { workspaceId, userId }, ({ records }) =>
      records.devices.claim(id, connection),
    );
  } catch (error) {
    if (isProblem(error) && error.code === "not_found") {
      return false;
    }
    throw error;
  }
}
