import { MAC } from "@company/shared";
import type { Change, ConversationEvent, Reply, ThreadFile } from "@company/shared";
import type { ModelMessage } from "ai";
import { isAboutNote, remembered } from "../agents/notes.rules.ts";
import { stoppedReceipt } from "../computers/receipts.text.ts";
import type { StartedSkill } from "../skills/skills.schemas.ts";
import { changeBy, lookupOf, resultOf } from "../tools/results.text.ts";
import { partsOf } from "./history.rules.ts";
import type { ContentOf, OfRun, RunEvent, Saved } from "./runs.schemas.ts";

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

const stoppedChange = (command: ContentOf<"stopped">["command"]) =>
  command && stoppedReceipt(command).shown;

function waitsFor({ reason, questions }: ContentOf<"results">["waiting"][number]) {
  if (questions.length > 0) {
    return "asks";
  }
  return reason === "request" ? "undecided" : "paused";
}

/** Whether an allowed call did what it was for. The card says what became of any other. */
function isChanged(change: Change): boolean {
  switch (change.kind) {
    case "page":
      return !!change.page;
    case "issue":
      return !!change.issue;
    case "project":
      return !!change.project;
    case "customer":
      return !!change.customer;
    case "label":
    case "salesSettings":
      return change.isDone;
    case "trash":
      return !!change.item;
    case "routine":
      return !!change.routine;
    case "suggestion":
      return !!change.suggestion;
    case "thread":
      return !!change.thread;
    default:
      return true;
  }
}

/** An allowed call shows like any other once it did something. */
function madeOnScreen(position: number, made: ContentOf<"made">): ConversationEvent | null {
  const change = made.tool === MAC ? null : changeBy(made);
  return change && isChanged(change) ? { position, kind: "result", change } : null;
}

type WithWords = "question" | "message" | "continued" | "task" | "note";
/** What people see of an event that holds someone's words. */
function wordsOnScreen(
  position: number,
  { kind, content }: Extract<RunEvent, { kind: WithWords }>,
): ConversationEvent {
  const { by, files } = content;
  switch (kind) {
    case "question":
    case "message": {
      const { text, delegateTo } = content;
      const skills = named(content.skills);
      return { position, kind, text, by, for: content.for, delegateTo, skills, files };
    }
    case "continued": {
      const { text, reason, delegateTo } = content;
      return { position, kind, text, reason, by, delegateTo, skills: named(content.skills), files };
    }
    case "task":
      return { position, kind, text: content.text, by, for: content.for, files };
    case "note": {
      const { text, to } = content;
      return { position, kind, text, by, for: content.for, to, files };
    }
  }
}

/** Null for what only the card shows. */
export function toScreen({
  position,
  event,
  runId,
  forId,
}: OfRun & { forId: string }): ConversationEvent | null {
  switch (event.kind) {
    case "sent":
    case "closed":
    case "waited":
    case "spent":
      return null;
    case "result":
      return { position, kind: event.kind, change: changeOf(event, forId) };
    case "made":
      return madeOnScreen(position, event.content);
    case "company": {
      const { by, device, picked } = event.content;
      return { position, kind: event.kind, runId, by, device, model: picked.model };
    }
    case "decided":
      return { position, kind: event.kind, runId, requestId: event.content.requestId };
    case "results": {
      const { done, waiting } = event.content;
      return {
        position,
        kind: event.kind,
        runId,
        done: done.map(({ taskId, state, files }) => ({ taskId, state, files })),
        waiting: waiting.map((task) => ({ taskId: task.taskId, state: waitsFor(task) })),
      };
    }
    case "routine": {
      const { routine, text, at, startedBy, happened, news: told, isBack, late } = event.content;
      const lateAt = late?.at ?? null;
      // What they say stays with the agent.
      const news = told && told.entries.length + told.more;
      const shown = { routine, text, at, startedBy, happened, news, isBack, lateAt };
      return { position, kind: event.kind, ...shown };
    }
    case "step":
      return { position, kind: event.kind, ...replyOf(event.content.messages) };
    case "summary":
      return { position, kind: event.kind, text: event.content.text, upTo: event.content.upTo };
    case "stopped": {
      const { text, command } = event.content;
      return { position, kind: event.kind, text, change: stoppedChange(command) };
    }
    case "learned":
      return { position, kind: event.kind, ...event.content };
    case "undone":
      return { position, kind: event.kind, lesson: event.content.lesson, by: event.content.by };
    case "copied": {
      const { request: _, ...shown } = event.content;
      return { position, kind: event.kind, ...shown, sharedBy: forId };
    }
    default:
      return wordsOnScreen(position, event);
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
export function resultsIn({ kind, content }: RunEvent): Array<string> {
  switch (kind) {
    case "step":
      return lookupsOf(content.messages).map(({ output }) => resultOf(output));
    case "result":
    case "made":
      return [resultOf(content.output, content.tool)];
    case "stopped":
      return content.command ? [resultOf(stoppedReceipt(content.command))] : [];
    default:
      return [];
  }
}
