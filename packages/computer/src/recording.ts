import { z } from "zod";
import { recordedAction } from "./contract.ts";
import type { RecordedAction, Recording } from "./contract.ts";
import { hidePasswords, secretWords } from "./passwords.ts";
import { Problem } from "./problem.ts";

const MAX_ACTIONS = 1000;
const MAX_MILLISECONDS = 10 * 60 * 1000;

/** The last recording, in memory only. */
let recording: (Recording & { id: string; startedAt: number }) | null = null;

/** Its ID, or null while nothing is recorded. */
export const runningRecording = () => (recording?.state === "recording" ? recording.id : null);

/** The ID of a running recording that has reached its limit. */
export const fullRecording = () =>
  recording &&
  (recording.actions.length >= MAX_ACTIONS || Date.now() - recording.startedAt > MAX_MILLISECONDS)
    ? runningRecording()
    : null;

/** Returns whether it is new. */
export function beginRecording(id: string) {
  if (recording?.id === id) {
    return false;
  }
  if (runningRecording() !== null) {
    throw new Problem("busy", "Another recording is running.");
  }
  recording = { id, state: "recording", startedAt: Date.now(), actions: [] };
  return true;
}

export function endRecording() {
  if (recording) {
    recording.state = "ended";
  }
}

export function readRecording(id: string, after: number): Recording {
  if (recording?.id !== id) {
    throw new Problem("not_found", "There is no recording with this ID.");
  }
  return { state: recording.state, actions: recording.actions.slice(after) };
}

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
    url: hidePasswords(withoutSecrets(url)),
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
  const target = {
    role: hidePasswords(role).slice(0, 40),
    name: hidePasswords(name).slice(0, 120),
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
            : hidePasswords(action.value).slice(0, 2000),
      };
    case "upload":
      return { ...action, target, value: hidePasswords(action.value).slice(0, 2000) };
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
