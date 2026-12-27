import { z } from "zod";
import { recordedAction } from "./contract.ts";
import type { ComputerStatus, RecordedAction, Recording, RecordingOwner } from "./contract.ts";
import { hideSecrets, secretWords } from "./passwords.ts";
import { Problem } from "./problem.ts";

const MAX_ACTIONS = 1000;
const MAX_MILLISECONDS = 10 * 60 * 1000;
/** Long enough for its person to notice that it ended by itself and to use it. */
const KEEP_MILLISECONDS = 5 * 60 * 1000;
const PAGE_LENGTH = 8000;

type Kept = Omit<Recording, "state"> &
  RecordingOwner & { id: string; startedAt: number; endedAt: number | null };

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
  };
  return true;
}

/**
 * Looks through everything once more, because a password can have been typed into another field, or
 * have been on a page, before it was typed into its own.
 */
export function endRecording(page: string | null) {
  if (recording) {
    recording.endedAt = Date.now();
    recording.actions = recording.actions.map((action) =>
      cut({ ...action, url: hideSecrets(action.url) }, false),
    );
    recording.page = page && withoutSecretLines(page).slice(0, PAGE_LENGTH);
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

/** A page can show a new password or a code that nobody typed. */
const withoutSecretLines = (page: string) =>
  hideSecrets(page)
    .split("\n")
    .filter((line) => !secretWords.test(line))
    .join("\n");

const passwordReport = z.object({ isPassword: z.literal(true) });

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
    url: hideSecrets(withoutSecrets(url)),
  });
  if (data) {
    recording.actions.push(cut(data, passwordReport.safeParse(reported).success));
  }
}

function cut(action: RecordedAction, isPassword: boolean): RecordedAction {
  if (action.kind === "navigate") {
    return action;
  }
  const { role, name } = action.target;
  const shown = hideSecrets(name);
  const target = {
    role: hideSecrets(role).slice(0, 40),
    // Such as “Copy code 482913”.
    name: (secretWords.test(name) ? shown.replaceAll(/\d{4,}/gu, "(hidden)") : shown).slice(0, 120),
  };
  switch (action.kind) {
    case "type":
    case "choose":
      return {
        ...action,
        target,
        value:
          isPassword || secretWords.test(name) || action.value === null
            ? null
            : hideSecrets(action.value).slice(0, 2000),
      };
    case "upload":
      return { ...action, target, value: hideSecrets(action.value).slice(0, 2000) };
    default:
      return { ...action, target };
  }
}

/** Letters and digits mixed at length are an identifier or a sign-in link rather than words. */
const isRandom = (part: string) => /(?=[a-z\d]*\d)(?=[a-z\d]*[a-z])[a-z\d]{12}/iu.test(part);

/**
 * A form sent with GET puts a password into the next address, and links to sign in carry a token. Only
 * the names of the query stay.
 */
export function withoutSecrets(address: string) {
  if (!URL.canParse(address)) {
    return "";
  }
  const { protocol, origin, pathname, searchParams } = new URL(address);
  if (protocol !== "https:" && protocol !== "http:") {
    return protocol;
  }
  const path = pathname.split("/").map((part) => (isRandom(part) ? "…" : part));
  const query = [...new Set(searchParams.keys())].map((name) =>
    isRandom(name) ? "…" : name + "=…",
  );
  return (origin + path.join("/") + (query.length > 0 ? "?" + query.join("&") : "")).slice(0, 2000);
}
