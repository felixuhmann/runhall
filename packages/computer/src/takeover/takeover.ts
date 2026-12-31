import { setTimeout as sleep } from "node:timers/promises";
import { closePendingTabs } from "../browser/actions.ts";
import { dismissDialogs, driveBrowser } from "../browser/browser.ts";
import {
  findFirstPage,
  flushFields,
  readVisiblePage,
  recordAddress,
} from "../browser/demonstration.ts";
import { showTab } from "../browser/tabs.ts";
import type { RecordingOwner, Takeover } from "../contract.ts";
import { clearClipboard, releaseKeys } from "../desktop/screen.ts";
import {
  actionsFinished,
  currentDriver,
  hasInput,
  isOverdue,
  keepDriving,
  setDriver,
  setInput,
} from "./driver.ts";
import { Problem } from "../problem.ts";
import { createQueue } from "../queue.ts";
import { beginRecording, deleteRecording, endRecording, runningRecording } from "./recording.ts";
import { closeOtherViewers } from "../desktop/viewers.ts";

/**
 * Takeovers, hand-backs and recordings happen one after the other. A repeated request therefore finds
 * the first one done, and none of them sees another one halfway.
 */
const inTurn = createQueue();

// The last key or click travels through the viewer separately from the HTTP request.
const waitForInput = () => sleep(300);

function refuseOthers(person: string) {
  const current = currentDriver();
  if (current && current.person !== person) {
    throw new Problem("busy", current.name + " is using this computer.");
  }
  return current;
}

/** Agents get nothing from the first moment on. The person gets the screen once their actions are over. */
export const takeOver = ({ person, name, thread }: Takeover) =>
  inTurn(async () => {
    const current = refuseOthers(person);
    if (current) {
      return current;
    }
    setDriver({ person, name, thread });
    closeOtherViewers(person);
    try {
      // Let a short action finish. Close an unresponsive tab before accepting input.
      const timer = setTimeout(closePendingTabs, 2000);
      await actionsFinished();
      clearTimeout(timer);
      if (thread) {
        await showTab(thread);
      }
      await driveBrowser(true);
      setInput(true);
    } catch (error) {
      setDriver(null);
      throw error;
    }
    keepDriving();
    return currentDriver();
  });

export const handBack = (person: string) =>
  inTurn(async () => {
    const previous = refuseOthers(person);
    if (previous) {
      await endTakeover("hand-back");
    }
    return previous;
  });

/** Called every second. Someone may have pressed a key again before its turn comes. */
export const endOverdueTakeover = () =>
  inTurn(async () => {
    if (isOverdue()) {
      await endTakeover("idle");
    }
  });

/** Also ends a recording, which keeps what it has. */
async function endTakeover(reason: "hand-back" | "idle") {
  await waitForInput();
  if (reason === "idle" && !isOverdue()) {
    return;
  }
  setInput(false);
  try {
    await releaseKeys();
    await dismissDialogs();
    await clearClipboard();
    await driveBrowser(false);
  } finally {
    await finishRecording().finally(() => setDriver(null));
  }
}

/** Only a driver records, so that no action of an agent gets into it. */
export const startRecording = (id: string, owner: RecordingOwner) =>
  inTurn(async () => {
    if (!hasInput(owner.person)) {
      throw new Problem("busy", "Take over the screen first.");
    }
    // Before it begins, so that its address comes before everything that someone does.
    const page = await findFirstPage(owner.thread);
    // Nothing is recorded yet, so this drops what was typed before.
    await flushFields(2000);
    if (beginRecording(id, owner) && page) {
      recordAddress(page);
    }
  });

/** Does nothing when another recording has begun since. */
export const stopRecording = (id: string) =>
  inTurn(async () => {
    if (runningRecording() === id) {
      await waitForInput();
      await finishRecording();
    }
  });

export const dropRecording = (id: string, owner: RecordingOwner) =>
  inTurn(async () => deleteRecording(id, owner));

async function finishRecording() {
  if (runningRecording() !== null) {
    let page: string | null = null;
    try {
      // Longer, because a password that a busy page has not reported yet cannot be hidden.
      await flushFields(5000);
      page = await readVisiblePage();
    } finally {
      endRecording(page);
    }
  }
}
