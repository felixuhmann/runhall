import { randomUUID } from "node:crypto";
import { DEVICE_CODE_TRIES, DEVICE_REQUEST_MINUTES, runnerFile } from "@company/shared";
import type { api } from "@company/shared";
import type { z } from "zod";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { hashToken } from "../../platform/token.ts";
import { transition } from "../runs/tasks.service.ts";
import { hashCode, newCode } from "./connect-code.rules.ts";
import type { deviceLookups } from "./gateway.repository.ts";

export type DeviceOfKey = NonNullable<
  Awaited<ReturnType<ReturnType<typeof deviceLookups>["ofKey"]>>
>;

/** The program for computers that this installation gives out. */
export interface RunnerFiles {
  /** The SHA-256 of the program. */
  version: string;
  program: Uint8Array<ArrayBuffer>;
  /** The same as a package for `npx`. */
  package: Uint8Array<ArrayBuffer>;
}

type Devices = typeof api.devices;
type Input<Name extends "request" | "allow"> = z.output<Devices[Name]["json"]>;
type Output<Name extends "request" | "readRequest" | "readState" | "list"> = z.output<
  Devices[Name]["response"]
>;

/** Everyone can ask, so this keeps strangers from filling the table. */
const OPEN_REQUESTS = 500;

export async function requestDevice(
  { database, baseUrl }: Runtime,
  input: Input<"request">,
): Promise<Output<"request">> {
  const [id, code] = [randomUUID(), newCode()];
  const isAdded = await database.devices.addRequest(
    { id, ...input, codeHash: hashCode(id, code) },
    { minutes: DEVICE_REQUEST_MINUTES, most: OPEN_REQUESTS },
  );
  if (!isAdded) {
    throw new Problem("too_many_requests");
  }
  return { id, code, link: baseUrl + "/connect/" + id };
}

export async function readDeviceRequest(
  { database }: Runtime,
  requestId: string,
): Promise<Output<"readRequest">> {
  const request = await database.devices.request(requestId, DEVICE_CODE_TRIES);
  if (!request) {
    throw new Problem("not_found");
  }
  return request;
}

export async function refuseDevice({ database }: Runtime, requestId: string): Promise<null> {
  await database.devices.removeRequest(requestId);
  return null;
}

/** The device that has this key, or null. */
export const deviceOf = ({ database }: Runtime, key: string) =>
  database.devices.ofKey(hashToken(key));

/** What a computer hears while its person has not decided yet, and after. */
export async function readDeviceState(runtime: Runtime, key: string): Promise<Output<"readState">> {
  if (await runtime.database.devices.isWaiting(hashToken(key), DEVICE_CODE_TRIES)) {
    return { state: "waiting" };
  }
  const device = await deviceOf(runtime, key);
  if (!device) {
    throw new Problem("not_found");
  }
  return { state: "allowed", workspace: device.workspace, person: device.person };
}

export async function allowDevice(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { requestId, code, userId }: Input<"allow">,
): Promise<null> {
  const triesLeft = await enter(
    database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async ({ records: { devices } }) => {
      if (userId !== actor.id) {
        throw new Problem("wrong_account");
      }
      const request = await devices.lockRequest(requestId, DEVICE_CODE_TRIES);
      if (!request) {
        throw new Problem("not_found");
      }
      if (request.codeHash !== hashCode(requestId, code)) {
        await devices.countWrongTry(requestId);
        return DEVICE_CODE_TRIES - request.wrongTries - 1;
      }
      await devices.add(request, actor.id);
      return null;
    },
  );
  // Only now, because an error inside would take back the count.
  if (triesLeft !== null) {
    throw new Problem("wrong_code", { triesLeft });
  }
  return null;
}

export function listDevices(
  { database, baseUrl }: Runtime,
  actor: Actor,
  workspaceId: string,
  runnerVersion: string,
): Promise<Output<"list">> {
  const program = `npx --yes --package=${baseUrl}${runnerFile(runnerVersion, "tgz")} runhall`;
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => ({
    devices: (await records.devices.all()).map(({ seenAt, ...device }) => ({
      ...device,
      seenAt: seenAt?.toISOString() ?? null,
    })),
    command: `${program} connect ${baseUrl}`,
    chatGptCommand: `${program} chatgpt`,
  }));
}

/** Has it read again what it offers and what is left of its plans. */
export const refreshDevice = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, deviceId }: { workspaceId: string; deviceId: string },
): Promise<null> =>
  enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    if (!(await records.devices.askReport(deviceId))) {
      throw new Problem("not_found");
    }
    return null;
  });

/** Whoever holds its connection notices within a second. */
export async function disconnectDevice(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, deviceId }: { workspaceId: string; deviceId: string },
): Promise<null> {
  await database.queue.ready();
  // For itself, because threads on the device change with it.
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    const waiting = await records.runs.waitingOn(deviceId);
    if (!(await records.devices.remove(deviceId))) {
      throw new Problem("not_found");
    }
    // Each has paused by now, which whoever handed it over has to know.
    for (const id of waiting) {
      await records.asThreadReader(id, () => transition(records, id, async () => undefined));
    }
    return null;
  });
}
