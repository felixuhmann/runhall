import { macCall } from "@company/shared";
import type { HarnessTurn } from "../harness.ts";
import { countsOf, toolResults } from "./events.ts";
import type { Used } from "./events.ts";
import { TOOL_PREFIX } from "./tools.ts";

/** One answer of the model while it arrives. */
export interface Response {
  id: string;
  /** The one that answers, whatever name the turn asked for. */
  model: string;
  text: string;
  calls: Array<{ id: string; name: string; json: string }>;
  usage: Used;
  stopReason: string | null;
}

const inputOf = (json: string) => macCall.shape.input.parse(JSON.parse(json || "{}"));

/** The steps and calls that Runhall gets of the answers of Claude Code. */
export function openSteps(io: HarnessTurn) {
  const calls = new Map<string, PromiseWithResolvers<boolean>>();
  /** Calls that Runhall refused already. */
  const refusals = new Set<string>();
  /** Those of its own tools, and those that have a result. */
  const own = new Set<string>();
  const done = new Set<string>();
  /** Tokens of responses that make no step. */
  let spent = { input: 0, output: 0 };

  /**
   * Claude Code runs a call before the answer that has it is complete. Says once Runhall has the step,
   * or that the call is in none.
   */
  const known = (id: string) => {
    const it = calls.get(id) ?? Promise.withResolvers<boolean>();
    calls.set(id, it);
    return it;
  };

  /** A call as the step has it. */
  const shownCall = ({ id: callId, name, json }: Response["calls"][number]) => {
    const input = inputOf(json);
    if (name.startsWith(TOOL_PREFIX)) {
      return { callId, of: "runhall" as const, tool: name.slice(TOOL_PREFIX.length), input };
    }
    own.add(callId);
    return { callId, of: "harness" as const, tool: name, input };
  };

  function send(
    { text, calls: made, usage: used }: Response,
    { isLast = false, session = null }: { isLast?: boolean; session?: string | null } = {},
  ) {
    const shown = made.filter(({ name }) => name !== "ToolSearch");
    const { output, ...read } = countsOf(used);
    const input = Object.values(read).reduce((sum, it) => sum + it, 0);
    const tokens = { input: spent.input + input, output: spent.output + output };
    const isNothing = made.length > 0 && shown.length === 0 && !text.trim();
    spent = isNothing ? tokens : { input: 0, output: 0 };
    if (!isNothing) {
      io.step({
        text,
        calls: shown.map(shownCall),
        tokens,
        isLast,
        session,
      });
    }
    for (const { id, name } of made) {
      known(id).resolve(name !== "ToolSearch");
    }
  }

  return {
    send,
    /** The answer that has them broke off, and Claude Code asks again. */
    drop: ({ calls: lost }: Response) => {
      for (const { id } of lost) {
        known(id).resolve(false);
      }
    },
    known: (id: string) => known(id).promise,
    refuse: (id: string) => refusals.add(id),
    results: (content: unknown) => {
      for (const result of toolResults.safeParse(content).data ?? []) {
        if ("tool_use_id" in result) {
          const { tool_use_id: id, is_error: isError = false, content: given } = result;
          done.add(id);
          const text =
            typeof given === "string"
              ? given
              : given.map((it) => it.text ?? `[${it.type}]`).join("\n");
          void known(id).promise.then((isKnown) => {
            if (isKnown && own.has(id) && !refusals.has(id)) {
              io.did({ callId: id, status: isError ? "failed" : "done", text });
            }
          });
        }
      }
    },
    /** Whether a call of its own has no result yet. */
    isBusy: () => [...own].some((id) => !done.has(id)),
    /** Whether a call of its own has a result. */
    isDone: (id: string) => done.has(id),
  };
}
