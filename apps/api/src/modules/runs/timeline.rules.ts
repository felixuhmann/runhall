import { MAC } from "@company/shared";
import type { Change, ConversationEvent, Reply, ThreadFile } from "@company/shared";
import type { ModelMessage } from "ai";
import { isAboutNote, remembered } from "../agents/notes.rules.ts";
import { stoppedReceipt } from "../computers/receipts.text.ts";
import type { StartedSkill } from "../skills/skills.schemas.ts";
import { changeBy, lookupOf, resultOf } from "../tools/results.text.ts";
import { partsOf } from "./history.rules.ts";
import type { RunEvent, OfRun, Saved } from "./runs.schemas.ts";

const named = (skills: Array<StartedSkill>) =>
  skills.map(({ id, name, version }) => ({ id, name, version }));

function changeOf(event: Extract<RunEvent, { kind: "result" }>, forId: string): Change | null {
  if (event.content.waitsFor) {
    return null;
  }
  if (isAboutNote(event)) {
    const { data } = remembered.safeParse(event.content.output);
    return { kind: "note", about: forId, isSaved: data?.isSaved ?? false };
  }
  return changeBy(event.content);
}

/** Null for what only the card shows. */
export function toScreen({
  position,
  event,
  runId,
  forId,
}: OfRun & { forId: string }): ConversationEvent | null {
  const { kind, content } = event;
  switch (kind) {
    case "question":
    case "message":
      return {
        position,
        kind,
        text: content.text,
        by: content.by,
        for: content.for,
        delegateTo: content.delegateTo,
        skills: named(content.skills),
        files: content.files,
      };
    case "result":
      return { position, kind, change: changeOf(event, forId) };
    case "made": {
      const change = content.tool === MAC ? null : changeBy(content);
      const isChanged =
        change &&
        (change.kind !== "page" || change.page) &&
        (change.kind !== "issue" || change.issue) &&
        (change.kind !== "project" || change.project) &&
        (change.kind !== "customer" || change.customer) &&
        (change.kind !== "label" || change.isDone) &&
        (change.kind !== "salesSettings" || change.isDone) &&
        (change.kind !== "trash" || change.item) &&
        (change.kind !== "routine" || change.routine) &&
        (change.kind !== "suggestion" || change.suggestion) &&
        (change.kind !== "thread" || change.thread);
      return isChanged ? { position, kind: "result", change } : null;
    }
    case "sent":
    case "closed":
    case "waited":
    case "spent":
      return null;
    case "company":
      return {
        position,
        kind,
        runId,
        by: content.by,
        device: content.device,
        model: content.picked.model,
      };
    case "decided":
      return { position, kind, runId, requestId: content.requestId };
    case "results":
      return {
        position,
        kind,
        runId,
        done: content.done.map(({ taskId, state, files }) => ({ taskId, state, files })),
        waiting: content.waiting.map(({ taskId, reason, questions }) => ({
          taskId,
          state: questions.length > 0 ? "asks" : reason === "request" ? "undecided" : "paused",
        })),
      };
    case "task":
      return {
        position,
        kind,
        text: content.text,
        by: content.by,
        for: content.for,
        files: content.files,
      };
    case "routine": {
      const { routine, text, at, startedBy, happened, isBack, late } = content;
      const lateAt = late?.at ?? null;
      // What they say stays with the agent.
      const news = content.news && content.news.entries.length + content.news.more;
      return { position, kind, routine, text, at, startedBy, happened, news, isBack, lateAt };
    }
    case "step":
      return { position, kind, ...replyOf(content.messages) };
    case "summary":
      return { position, kind, text: content.text, upTo: content.upTo };
    case "continued":
      return {
        position,
        kind,
        text: content.text,
        reason: content.reason,
        by: content.by,
        delegateTo: content.delegateTo,
        skills: named(content.skills),
        files: content.files,
      };
    case "stopped":
      return {
        position,
        kind,
        text: content.text,
        change: content.command && stoppedReceipt(content.command).shown,
      };
    case "note":
      return {
        position,
        kind,
        text: content.text,
        by: content.by,
        for: content.for,
        to: content.to,
        files: content.files,
      };
    case "learned":
      return { position, kind, ...content };
    case "undone":
      return { position, kind, lesson: content.lesson, by: content.by };
    case "copied": {
      const { request: _, ...shown } = content;
      return { position, kind, ...shown, sharedBy: forId };
    }
  }
}

function lookupsOf(messages: Array<ModelMessage>) {
  const parts = partsOf(messages);
  const results = new Map(
    parts.flatMap((part) => (part.type === "tool-result" ? [[part.toolCallId, part.output]] : [])),
  );
  return parts.flatMap((part) => {
    if (part.type !== "tool-call") {
      return [];
    }
    const stored = results.get(part.toolCallId);
    const output = stored && "value" in stored ? stored.value : null;
    const lookup = lookupOf(part, output);
    return lookup ? [{ lookup, output }] : [];
  });
}

export const replyOf = (messages: Array<ModelMessage>): Reply => ({
  text: partsOf(messages)
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(""),
  lookups: lookupsOf(messages).map(({ lookup }) => lookup),
});

/** What the agent attached to its answers. */
export const attachedIn = (saved: Array<Saved>): Array<ThreadFile> =>
  saved.flatMap(({ event }) => {
    const change =
      event.kind === "result" || event.kind === "made" ? changeBy(event.content) : null;
    return change?.kind === "file" ? [change.file] : [];
  });

/** What the lookups of a step gave the model, or a call that changed something. */
export const resultsIn = ({ kind, content }: RunEvent): Array<string> =>
  kind === "step"
    ? lookupsOf(content.messages).map(({ output }) => resultOf(output))
    : kind === "result" || kind === "made"
      ? [resultOf(content.output, content.tool)]
      : kind === "stopped" && content.command
        ? [resultOf(stoppedReceipt(content.command))]
        : [];
