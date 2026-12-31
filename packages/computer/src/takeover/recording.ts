import { z } from "zod";
import { recordedAction } from "../contract.ts";
import type { ComputerStatus, Recording, RecordingOwner } from "../contract.ts";
import { Problem } from "../problem.ts";
import { knownPasswords, rememberPassword, searchFor, secretWords } from "./passwords.ts";
import { hideInAction, hideInPage, withoutSecrets } from "./redact.ts";

const MAX_ACTIONS = 1000;
const MAX_MILLISECONDS = 10 * 60 * 1000;
/** Long enough for its person to notice that it ended by itself and to use it. */
const KEEP_MILLISECONDS = 5 * 60 * 1000;
/** Far more than what is kept in the end, so that no secret is cut in two before it is hidden. */
const REPORTED_LENGTH = 20_000;

/** Until it is checked, it has what the pages reported, and nobody gets it. */
type Kept = Omit<Recording, "state"> &
  RecordingOwner & {
    id: string;
    startedAt: number;
    endedAt: number | null;
    /** Whether every page has reported its passwords since the end, and they are hidden. */
    isChecked: boolean;
    /** Codes, and the passwords that someone was done with. */
    secrets: Set<string>;
  };

/** The last recording, in memory only. */
let recording: Kept | null = null;

/** Its ID, or null while nothing is recorded. */
export const runningRecording = () => (recording?.endedAt === null ? recording.id : null);

/** Its ID, or null once it can be given out. */
export const uncheckedRecording = () => (recording?.isChecked === false ? recording.id : null);

/** The ID of a running recording that has reached its limit. */
export const fullRecording = () =>
  recording &&
  (recording.actions.length >= MAX_ACTIONS || Date.now() - recording.startedAt > MAX_MILLISECONDS)
    ? runningRecording()
    : null;

/** Returns whether it is new. */
export function beginRecording(id: string, { person, thread }: RecordingOwner) {
  if (recording?.id === id) {
    checkOwner(id, { person, thread });
    return false;
  }
  const isOwn = recording?.person === person && recording.thread === thread;
  if (runningRecording() !== null || (recording && !isOwn)) {
    throw new Problem("busy", "Another recording is running or waits for its person.");
  }
  recording = {
    id,
    person,
    thread,
    startedAt: Date.now(),
    endedAt: null,
    actions: [],
    page: null,
    isChecked: false,
    // Someone can replace one that they typed before.
    secrets: new Set(knownPasswords()),
  };
  return true;
}

/**
 * A page can show what is in a password field before someone is done with it, for example in the address
 * that it goes to.
 */
function keepPasswords({ secrets }: Kept) {
  for (const password of knownPasswords()) {
    secrets.add(password);
  }
}

export function endRecording(page: string | null) {
  if (recording) {
    keepPasswords(recording);
    recording.endedAt = Date.now();
    recording.page = page;
  }
}

/**
 * The only place that hides something, and only once every page has reported. Before that a secret can
 * be missing, and what is hidden too early cannot be recognised as a part of it any more.
 */
export function checkRecording() {
  if (!recording?.endedAt || recording.isChecked) {
    return;
  }
  keepPasswords(recording);
  const { actions, page, secrets } = recording;
  try {
    const search = searchFor(secrets);
    const checked = {
      actions: actions.map((action) => hideInAction(action, search)),
      page: page && hideInPage(page, search),
    };
    Object.assign(recording, checked, { isChecked: true });
    secrets.clear();
  } catch {
    // The error can quote what it failed on. The recording stays unchecked, so nobody gets it.
    console.error("The secrets of a recording could not be hidden.");
  }
}

/** Called every second. A laptop that was closed never asks for it. */
export function forgetOldRecording() {
  if (recording?.endedAt && Date.now() - recording.endedAt > KEEP_MILLISECONDS) {
    recording = null;
  }
}

export function checkOwner(id: string, { person, thread }: RecordingOwner) {
  if (recording?.id !== id || recording.person !== person || recording.thread !== thread) {
    throw new Problem("not_found", "There is no recording with this ID.");
  }
}

export function deleteRecording(id: string, { person, thread }: RecordingOwner) {
  if (recording?.id === id && recording.person === person && recording.thread === thread) {
    recording = null;
  }
}

export function currentRecording(): ComputerStatus["recording"] {
  if (!recording) {
    return null;
  }
  const { id, person, thread, startedAt, endedAt, actions } = recording;
  const state = endedAt === null ? "recording" : "ended";
  const milliseconds = (endedAt ?? Date.now()) - startedAt;
  return { id, person, thread, state, milliseconds, actions: actions.length };
}

/** What is not checked is never given out. */
export function readRecording(id: string): Recording {
  if (recording?.id !== id) {
    throw new Problem("not_found", "There is no recording with this ID.");
  }
  if (runningRecording() !== null) {
    return { state: "recording", actions: [], page: null };
  }
  if (!recording.isChecked) {
    throw new Problem("busy", "The secrets in this recording are not hidden yet. Try again.");
  }
  return { state: "ended", actions: recording.actions, page: recording.page };
}

/** Takes what a page reports of a password field, also after the end. */
export function recordPassword(reported: unknown) {
  const password = rememberPassword(reported);
  if (password !== null && recording?.isChecked === false) {
    recording.secrets.add(password);
  }
}

/** What a page says about a field. `isShort` is one for few digits without another known purpose. */
const signs = z.object({ isPassword: z.boolean().catch(false), isShort: z.boolean().catch(false) });
const isCode = /^\d(?:[ -]?\d){3,7}$/u;
/** Other short numbers that people type. */
const ordinary = /post|zip|plz|amount|betrag|price|preis|quantity|menge|year|jahr/iu;

const shorten = (_: string, value: unknown) =>
  typeof value === "string" ? value.slice(0, REPORTED_LENGTH) : value;

/**
 * Keeps an action as a page reports it, while one is being recorded. The value of a secret field is
 * dropped even if the page sends it. A code is remembered also after the end and beyond the limits.
 */
export function record(url: string, reported: unknown) {
  if (recording?.isChecked !== false) {
    return;
  }
  const report = JSON.stringify({ ...Object(reported), url: withoutSecrets(url) });
  const { data } = recordedAction.safeParse(JSON.parse(report, shorten));
  if (!data) {
    return;
  }
  if ((data.kind === "type" || data.kind === "choose") && data.value !== null) {
    const { isPassword, isShort } = signs.parse(Object(reported));
    const { name } = data.target;
    const isTypedCode = data.kind === "type" && isCode.test(data.value);
    const isSecret = isPassword || secretWords.test(name);
    if (isSecret || (isTypedCode && isShort && !ordinary.test(name))) {
      if (isTypedCode) {
        recording.secrets.add(data.value);
      }
      data.value = null;
    }
  }
  if (runningRecording() !== null && fullRecording() === null) {
    recording.actions.push(data);
    keepPasswords(recording);
  }
}
