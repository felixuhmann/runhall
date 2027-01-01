import { randomUUID } from "node:crypto";
import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { DEVICE_ENVELOPE, DEVICE_MESSAGE_LIMIT } from "@company/shared";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { DeviceInUse } from "../models/open-model.service.ts";
import { readRefusal } from "./turn-state.service.ts";
import type { Turn, TurnState } from "./turn-state.service.ts";
import { beginOf, withoutSystem } from "./turns.rules.ts";
import type { Failure, Session } from "./turns.rules.ts";
import { savedBegin } from "./turns.schemas.ts";

/**
 * Gives the run back until the device reports again, together with what `finish` saves. The device is
 * locked first, so that a report comes either before this, which is then `back`, or after it and wakes
 * the run. `refused` when the plan or key failed meanwhile, because then the run has to pause and no
 * report may wake it. `lost` when the run was stopped or another worker has it.
 */
export async function letGo(
  state: TurnState,
  deviceId: string,
  finish: (records: WorkspaceRecords) => Promise<void> = async () => undefined,
): Promise<"waits" | "back" | "refused" | "lost"> {
  const { database, workspaceId, reader, personId, run, claim } = state;
  const outcome = await enterAs(database, workspaceId, reader, async ({ records }) => {
    if (personId === null) {
      throw new Error("A shared thread has no device");
    }
    const { runs, claims, turns, devices } = records;
    const isReady = await records.actingAs(personId, () => devices.lockReady(deviceId));
    if (isReady !== false) {
      return "back";
    }
    const latest = await runs.hold(claim.conversationId);
    if (!run || latest?.id !== run.runId || !(await claims.holds(run))) {
      return "lost";
    }
    const open = state.turn;
    const news =
      open && (await records.actingAs(personId, () => turns.news(open.id, open.heard + 1)));
    if (news?.part) {
      // It came back for a moment.
      return "back";
    }
    if (await readRefusal(state, records)) {
      return "refused";
    }
    await finish(records);
    await records.actingAs(personId, () => turns.end(claim));
    await claims.waitForDevice(run, { deviceId, hasStarted: state.hasStarted });
    return "waits";
  });
  if (outcome === "waits") {
    state.turn = null;
    state.isWaiting = true;
  }
  return outcome;
}

/** A new turn on the device, once it is there and the work is still that of this worker. */
export async function begin(
  state: TurnState,
  on: DeviceInUse,
  options: LanguageModelV4CallOptions,
  session: Session,
): Promise<Turn | Failure> {
  const { database, workspaceId, reader, personId, claim, isHeld } = state;
  const { deviceId } = on.picked;
  const sent = JSON.stringify(beginOf(claim.conversationId, on.picked, options, session));
  const prompt = withoutSystem(options.prompt);
  const { read } = session;
  if (Buffer.byteLength(sent) > DEVICE_MESSAGE_LIMIT - DEVICE_ENVELOPE) {
    return "too_long";
  }
  if ((await letGo(state, deviceId)) !== "back") {
    return "retry";
  }
  const next = savedBegin.parse(JSON.parse(sent));
  const id = randomUUID();
  const isBegun = await enterAs(database, workspaceId, reader, async ({ records }) => {
    await records.turns.holdTree(claim.conversationId);
    await records.runs.hold(claim.conversationId);
    if (personId === null || !(await isHeld(records))) {
      return false;
    }
    const refusal = await records.actingAs(personId, () =>
      records.turns.begin(claim, { id, deviceId, begin: next }),
    );
    state.isRefused = refusal !== null;
    return refusal === null;
  });
  return isBegun
    ? {
        id,
        on,
        prompt,
        heard: 0,
        told: 0,
        calls: new Set(),
        last: new Set(),
        waiting: new Set(),
        read,
        isClosing: false,
        isOver: false,
      }
    : "retry";
}
