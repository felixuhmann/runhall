import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { stateOf } from "../workspace.ts";
import type { Heard } from "./app-server.ts";
import { idOf, sendCall } from "./call.ts";
import type { Around, Call } from "./call.ts";
import { changedBy, commandAsks, exactly, outcomeOf, toolOf } from "./items.ts";
import type { CommandAsks, Item, OwnItem } from "./items.ts";
import { COMMAND_MS } from "./settings.ts";

function ownItem(its: Item): OwnItem {
  if (its.type === "dynamicToolCall") {
    throw new Error("A call changed its kind");
  }
  return its;
}

/** The state of all files that a call changes. Null when it changes none. */
async function stampOf(its: OwnItem) {
  const files = changedBy(its);
  return files.length === 0
    ? null
    : createHash("sha256")
        .update((await Promise.all(files.map(stateOf))).join("\n"))
        .digest("hex");
}

/** A call of a tool that Codex has itself. Someone may have to allow it. */
export async function takeOwn(call: Call, around: Around) {
  const { io, folder, checkSignIn } = around;
  const isRunning = call.its.type === "commandExecution" && call.its.processId !== null;
  const first = isRunning ? null : await Promise.race([call.asks.promise, call.end.promise]);
  const heard = first && "method" in first ? first : null;
  // A search has its words only at the end.
  const its = ownItem(first && "type" in first ? first : call.its);
  const asks = heard && its.type === "commandExecution" ? commandAsks.parse(heard.params) : null;
  const { tool, input } = toolOf(its, folder, asks);
  sendCall(around, call, { callId: its.id, of: "harness", tool, input });
  if (heard) {
    const isAllowed = await mayRun(
      around,
      its,
      asks,
      `${tool} ${JSON.stringify(input).slice(0, 300)}`,
    );
    await checkSignIn();
    if (!answer(around, heard, its.id, isAllowed)) {
      return;
    }
  }
  const last = await endOf(around, call, its);
  io.did({ callId: its.id, ...outcomeOf(last && ownItem(last)) });
}

/** Lets Codex begin or not. Returns whether it does. */
function answer(
  { io, server, turn, isEnded }: Around,
  heard: Heard,
  callId: string,
  isAllowed: boolean,
) {
  if (isAllowed && (turn.isOver || isEnded())) {
    io.did({
      callId,
      status: "not_run",
      text: "The answer was over before this could begin. Nothing was done.",
    });
    return false;
  }
  // Codex would ask its model about a no, and the turn closes.
  if (isAllowed || !io.closing.aborted) {
    server.reply(idOf(heard), { decision: isAllowed ? "accept" : "decline" });
  }
  return isAllowed;
}

/** How the call ended. Ends a command that takes too long. */
async function endOf({ server, processes, turn, isEnded }: Around, call: Call, its: OwnItem) {
  if (its.type === "commandExecution") {
    let isDone = false;
    void call.end.promise.then(() => (isDone = true));
    void processes.follow(() => isDone || isEnded());
  }
  const end = await Promise.race([
    call.end.promise,
    sleep(COMMAND_MS, undefined, { ref: false }).then(() => "late" as const),
  ]);
  if (end !== "late") {
    return end;
  }
  await server.request("thread/backgroundTerminals/clean", { threadId: turn.threadId });
  return call.end.promise;
}

/** Asks Runhall. Codex hears why not in words of its own, because its answer has no room for them. */
async function mayRun(
  { io, server, folder, turn, checkSignIn }: Around,
  its: OwnItem,
  asks: CommandAsks | null,
  about: string,
) {
  const place = asks?.cwd ?? folder;
  const { isAllowed, message } = await io.mayRun({
    callId: its.id,
    input: exactly(its, asks),
    folder: place,
    isElsewhere: place !== folder,
    stamp: () => stampOf(its),
  });
  if (isAllowed || io.closing.aborted) {
    return isAllowed;
  }
  const note = `Note from Runhall, not from a person, about your call ${about}\n${message}`;
  await checkSignIn();
  await server
    .request("turn/steer", {
      threadId: turn.threadId,
      expectedTurnId: turn.id,
      input: [{ type: "text", text: note }],
    })
    .catch(() => undefined);
  return false;
}
