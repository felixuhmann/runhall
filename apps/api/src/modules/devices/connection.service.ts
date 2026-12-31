import type { DeviceHarness, TurnUsage } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { logFailure } from "../../platform/failure-log.ts";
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

/** The device is offline from now on, unless a newer connection counts. */
export const releaseDevice = (
  { database }: Runtime,
  { workspaceId, userId, id }: DeviceOfKey,
  connection: string,
) =>
  database
    .inWorkspace({ workspaceId, userId }, ({ devices }) => devices.release(id, connection))
    .catch((error: unknown) => {
      logFailure("Releasing the connection of a device failed", error);
    });

/** What the computer offers from now on. Runs that waited for this go on. */
export async function saveReport(
  { database }: Runtime,
  { workspaceId, userId, id }: DeviceOfKey,
  connection: string,
  harnesses: Array<DeviceHarness>,
): Promise<void> {
  await database.queue.ready();
  await enter(database, { workspaceId, userId, lock: "shared" }, async ({ records }) => {
    if (await records.devices.report(id, connection, harnesses)) {
      await records.runs.wakeWaiting(id);
    }
  });
}

/** What a turn on the device used so far. It only counts, so everything goes on when this fails. */
export const saveTurnUsage = (
  { database }: Runtime,
  { workspaceId, userId, id }: DeviceOfKey,
  turnId: string,
  models: TurnUsage,
) =>
  database
    .inWorkspace({ workspaceId, userId }, ({ planUsage }) =>
      planUsage.save({ userId, deviceId: id }, turnId, models),
    )
    .catch((error: unknown) => {
      logFailure("Saving what a turn used failed", error);
    });
