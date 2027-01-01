import { isPlanPause, isUnderWay, mayChangeModel } from "@company/shared";
import type { Agent, Conversation, ThreadModel } from "@company/shared";
import {
  offeredNow,
  sourceIdOf,
  stillOffered,
  usesChatGpt,
  withoutNewCosts,
} from "@/features/models/model/sources";
import type { ModelSource } from "@/features/models/model/sources";

/**
 * The model a thread works with, and which other ones it may take. `offered` is undefined until it
 * has loaded.
 */
export function modelOfThread(
  { run, device, model: own, events }: Conversation,
  offered: Array<ModelSource> | undefined,
) {
  const isPaused = run.status === "paused";
  const isUnfinished = isPaused || isUnderWay(run.status);
  // Its device may say that it is signed out, and then offers nothing until Continue tried it again.
  const isHeld = run.waitsForDevice || isPlanPause(run.reason);
  /** Null once it is gone. */
  const model = isHeld ? own : stillOffered(offered, own);
  const mayChange = !model || mayChangeModel(run.reason);
  /** Its work went on without the device, and has ended. */
  const isBack = !isUnfinished && events.some(({ kind }) => kind === "company");
  // Work that is not done leaves its device for a model that the workspace pays in a dialog of its own.
  const isOnDevice = device !== null && isUnfinished;
  const current = isOnDevice ? own : model;
  const isNoneLeft = offered?.length === 0;
  return {
    model,
    /** Whether the next message can go along with another one. */
    mayPick: mayChange || isBack,
    /** Those it can take then. */
    sources:
      offered && current && ("deviceId" in current || isBack)
        ? withoutNewCosts(offered, current)
        : offered,
    mayLeaveDevice: device !== null && (run.waitsForDevice || (isPaused && mayChange)),
    isNoneLeft,
    /** Whether that has to be said. A pause for this reason says so itself. */
    isGone: model === null && !isOnDevice && (run.reason !== "model_removed" || isNoneLeft),
  };
}

/** Whether `value` uses the ChatGPT plan of this person. Not while its device says it is signed out. */
export function usesPlan(
  { run: { reason }, device, model }: Conversation,
  offered: Array<ModelSource> | undefined,
  value: ThreadModel | null,
): boolean {
  const isSignedOut =
    isPlanPause(reason) &&
    reason.because === "signed_out" &&
    reason.device === device &&
    model !== null &&
    "deviceId" in model &&
    model.harness === reason.harness;
  return usesChatGpt(
    isSignedOut ? offered?.filter(({ id }) => id !== sourceIdOf(model)) : offered,
    value,
  );
}

/**
 * The model of the first message to an agent. `kept` is the one that someone picked, also when it is
 * not offered any more.
 */
export function modelOfNewThread(
  {
    lastPicked,
    yours,
  }: Pick<Agent, "lastPicked"> & { yours: { model: ThreadModel | null } | null },
  picked: ThreadModel | null,
  sources: Array<ModelSource> | undefined,
  isShared: boolean,
): { model: ThreadModel | null; kept: ThreadModel | null } {
  // One that was picked on a device stays behind when the thread becomes a shared one.
  const kept = isShared && picked && "deviceId" in picked ? null : picked;
  if (kept) {
    // One that is gone since does not become that of the agent by itself, because the workspace pays it.
    return { model: offeredNow(sources, kept), kept };
  }
  const last = isShared ? null : offeredNow(sources, lastPicked);
  return { model: last ?? yours?.model ?? null, kept };
}
