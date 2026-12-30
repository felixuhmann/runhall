import { z } from "zod";
import { recordedAction } from "../contract.ts";
import type { ComputerStatus, Recording, RecordingOwner } from "../contract.ts";
import { Problem } from "../problem.ts";
import { secretWords } from "./passwords.ts";
import { cut, hide, withoutSecretLines, withoutSecrets } from "./redact.ts";

const MAX_ACTIONS = 1000;
const MAX_MILLISECONDS = 10 * 60 * 1000;
/** Long enough for its person to notice that it ended by itself and to use it. */
const KEEP_MILLISECONDS = 5 * 60 * 1000;
const PAGE_LENGTH = 8000;

type Kept = Omit<Recording, "state"> &
  RecordingOwner & {
    id: string;
    startedAt: number;
    endedAt: number | null;
    /** What was typed and looked like a code, to leave it out wherever it turns up. */
    codes: Array<string>;
  };

/** The last recording, in memory only. */
let recording: Kept | null = null;

const stateOf = ({ endedAt }: Kept) => (endedAt === null ? "recording" : "ended");

/** Its ID, or null while nothing is recorded. */
export const runningRecording = () => (recording?.endedAt === null ? recording.id : null);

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
    codes: [],
  };
  return true;
}

/**
 * Looks through everything once more, because a password can have been typed into another field, or
 * have been on a page, before it was typed into its own.
 */
export function endRecording(page: string | null) {
  if (recording) {
    const { codes } = recording;
    recording.endedAt = Date.now();
    recording.actions = recording.actions.map((action) =>
      cut({ ...action, url: hide(action.url, codes) }, false, codes),
    );
    recording.page = page && withoutSecretLines(page, codes).slice(0, PAGE_LENGTH);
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
  const milliseconds = (endedAt ?? Date.now()) - startedAt;
  return { id, person, thread, state: stateOf(recording), milliseconds, actions: actions.length };
}

export function readRecording(id: string, after: number): Recording {
  if (recording?.id !== id) {
    throw new Problem("not_found", "There is no recording with this ID.");
  }
  const { actions, page } = recording;
  return { state: stateOf(recording), actions: actions.slice(after), page };
}

/** What a page says about a field. `isShort` is one for few digits without another known purpose. */
const signs = z.object({ isPassword: z.boolean().catch(false), isShort: z.boolean().catch(false) });
const isCode = /^\d(?:[ -]?\d){3,7}$/u;
/** Other short numbers that people type. */
const ordinary = /post|zip|plz|amount|betrag|price|preis|quantity|menge|year|jahr/iu;

/**
 * Keeps an action, if one is being recorded. What a page reports is not trusted: everything is checked
 * and cut here, and the value of a password field is dropped even if the page sends it.
 */
export function record(url: string, reported: unknown) {
  if (!recording || runningRecording() === null || fullRecording() !== null) {
    return;
  }
  const { data } = recordedAction.safeParse({
    ...Object(reported),
    url: hide(withoutSecrets(url), recording.codes),
  });
  if (!data) {
    return;
  }
  const { isPassword, isShort } = signs.parse(Object(reported));
  if (data.kind === "type" && data.value !== null && isCode.test(data.value)) {
    const { name } = data.target;
    if (secretWords.test(name) || (isShort && !ordinary.test(name))) {
      recording.codes.push(data.value.replaceAll(/\D/gu, ""));
      data.value = null;
    }
  }
  recording.actions.push(cut(data, isPassword, recording.codes));
}
