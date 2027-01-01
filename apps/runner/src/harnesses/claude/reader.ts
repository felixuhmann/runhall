import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { TurnBegin } from "@company/shared";
import type { z } from "zod";
import { failed } from "../harness.ts";
import type { HarnessFailure, HarnessTurn } from "../harness.ts";
import type { countingUsage } from "../usage.ts";
import { countsOf, newest, streamed } from "./events.ts";
import { failureOf, limitOf, refused } from "./failures.ts";
import { openSteps } from "./steps.ts";
import type { Response } from "./steps.ts";
import { TOOL_PREFIX } from "./tools.ts";

/**
 * Takes the messages of Claude Code apart into the steps and calls of a turn. `onUsage` hears what an
 * answer used so far.
 */
export function reading(io: HarnessTurn, onUsage: ReturnType<typeof countingUsage>) {
  const steps = openSteps(io);
  let open: Response | null = null;
  /** A response without calls. Only what comes next says whether it was the last one. */
  let held: Response | null = null;

  /** Another response comes, so the one before it was not the last. */
  function begin({ id, model }: { id: string; model: string }) {
    if (held) {
      steps.send(held);
      held = null;
    }
    // The connection broke, and Claude Code asks again.
    if (open) {
      steps.drop(open);
    }
    open = { id, model, text: "", calls: [], usage: {}, stopReason: null };
  }

  /** The response is complete. */
  function end(response: Response) {
    if (response.stopReason === "refusal") {
      throw failed("failed", "Claude refused to answer");
    }
    if (response.calls.length > 0) {
      steps.send(response);
    } else {
      held = response;
    }
    open = null;
  }

  function stream(event: z.infer<typeof streamed>) {
    if (event.type === "message_start") {
      begin(event.message);
    }
    if (!open) {
      return;
    }
    if (event.type === "message_start" || event.type === "message_delta") {
      const now = event.type === "message_start" ? event.message.usage : event.usage;
      open.usage = newest(open.usage, now);
      onUsage(open.id, open.model, countsOf(open.usage));
    }
    if (event.type === "message_delta") {
      open.stopReason = event.delta.stop_reason ?? open.stopReason;
    } else if (event.type === "content_block_start" && "id" in event.content_block) {
      const { id, name } = event.content_block;
      open.calls.push({ id, name, json: "" });
    } else if (event.type === "content_block_delta" && "text" in event.delta) {
      open.text += event.delta.text;
      io.draft(open.text);
    } else if (event.type === "content_block_delta" && "partial_json" in event.delta) {
      const call = open.calls.at(-1);
      if (call) {
        call.json += event.delta.partial_json;
      }
    } else if (event.type === "message_stop") {
      end(open);
    }
  }

  return {
    known: steps.known,
    refuse: steps.refuse,
    results: steps.results,
    isDone: steps.isDone,
    stream: (event: unknown) => {
      const { data } = streamed.safeParse(event);
      if (data) {
        stream(data);
      }
    },
    /** Whether the last answer calls nothing. */
    hasAnswer: () => open === null && held !== null,
    /** Whether Claude Code would ask again, because the model did not finish that answer. */
    isCutOff: () => open === null && held !== null && held.stopReason !== "end_turn",
    /** Whether a call of its own is under way, or can be in the answer that comes now. */
    isBusy: () => (open?.calls.length ?? 0) > 0 || steps.isBusy(),
    /** Sends the answer that came before a failure. It may have cost something. */
    keep: () => {
      if (held) {
        steps.send(held);
      }
    },
    /** Claude Code is done. Returns false when it ended without an answer. */
    finish: (session: string | null) => {
      if (held) {
        steps.send(held, { isLast: true, session });
      }
      return held !== null;
    },
  };
}
export type Reading = ReturnType<typeof reading>;

/** Reads one message. Throws what ends the turn at once, and returns what ends it soon. */
export function read(
  message: SDKMessage,
  turn: Reading,
  { tools }: TurnBegin,
): HarnessFailure | null {
  if (message.type === "rate_limit_event") {
    return limitOf(message.rate_limit_info);
  }
  if (message.type === "system" && message.subtype === "init") {
    const missing = tools.find(({ name }) => !message.tools.includes(TOOL_PREFIX + name));
    if (missing) {
      throw failed("failed", "Claude Code did not take the tool " + missing.name);
    }
  } else if (message.type === "system" && message.subtype === "api_retry") {
    if (message.usage_limit) {
      // It would wait for hours by itself.
      throw refused("limit", message.usage_limit.resets_at);
    }
    // The first one comes with a renewed sign-in.
    if (message.error === "authentication_failed" && message.attempt > 1) {
      throw refused("signed_out");
    }
  } else if (message.type === "stream_event" && message.parent_tool_use_id === null) {
    turn.stream(message.event);
  } else if (message.type === "user" && message.parent_tool_use_id === null) {
    turn.results(message.message.content);
  } else if (message.type === "assistant" && message.error) {
    const { content } = message.message;
    return failureOf(
      message.error,
      content.flatMap((it) => (it.type === "text" ? [it.text] : [])).join("\n"),
    );
  }
  return null;
}
