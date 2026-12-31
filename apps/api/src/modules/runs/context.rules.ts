import type { Run } from "@company/shared";
import type { ModelMessage } from "ai";
import type { Saved, Step, OfRun } from "./runs.schemas.ts";
import { isSummary, isStep } from "./runs.schemas.ts";

/** A message for the model and the position of the event it comes from. */
export type Placed = ModelMessage & { position: number; isReport?: boolean };

export const CHARS_PER_TOKEN = 4;

export const estimateTokens = (messages: ReadonlyArray<ModelMessage>) =>
  Math.ceil(
    messages.reduce((sum, { content }) => sum + JSON.stringify(content).length, 0) /
      CHARS_PER_TOKEN,
  );

/** What the model requests that finished cost. */
const requestsIn = (saved: Array<Saved>) =>
  saved.flatMap(({ event }) =>
    event.kind === "step" || event.kind === "summary" || event.kind === "spent"
      ? [event.content]
      : [],
  );

/** What a request used. An endpoint that reports nothing counts as none. */
const tokensOf = ({ tokens: { input, output } }: Pick<Step, "tokens">) =>
  (input ?? 0) + (output ?? 0);

/** Whether there is a summary that no step has used yet. */
export const hasNewSummary = (saved: Array<Saved>) =>
  saved.findLastIndex(isSummary) > saved.findLastIndex(isStep);

const stepMessages = (rows: Array<Saved>) =>
  rows.flatMap(({ event }) => (event.kind === "step" ? event.content.messages : []));

/**
 * Tokens in the next request. The endpoint counted all but what came after the last reply. When
 * that reply ended an answer, it also counted the reasoning of that answer, which `kept` no longer
 * has.
 */
export function contextSize(
  saved: Array<OfRun>,
  kept: Array<OfRun>,
  messages: Array<Placed>,
): number {
  const start = saved.findLastIndex(isSummary) + 1;
  const counted = saved.slice(start).findLast(({ event }) => event.kind === "step");
  const tokens = counted?.event.kind === "step" ? tokensOf(counted.event.content) : 0;
  if (!counted || !tokens) {
    return estimateTokens(messages);
  }
  const isLeftOut = !kept.includes(counted);
  const ofAnswer = (rows: Array<OfRun>) =>
    isLeftOut ? stepMessages(rows.slice(start).filter(({ runId }) => runId === counted.runId)) : [];
  const since = messages.findLastIndex(({ role }) => role === "assistant") + 1;
  return (
    tokens -
    (estimateTokens(ofAnswer(saved)) - estimateTokens(ofAnswer(kept))) +
    estimateTokens(messages.slice(since))
  );
}

/**
 * What a run used. `isCutOff` says that one of its requests ended without a report. Those on a
 * device cost nothing, so they do not make the cost unknown.
 */
export function usedBy(own: Array<Saved>, isCutOff: boolean): Run["used"] {
  const requests = requestsIn(own);
  const paid = requests.filter((request) => "connectionId" in request);
  const costs = paid.flatMap(({ cost }) => cost ?? []);
  const usd =
    costs.length > 0 && costs.length === paid.length
      ? costs.reduce((sum, cost) => sum + cost, 0)
      : null;
  return {
    usd,
    tokens: requests.reduce((sum, request) => sum + tokensOf(request), 0),
    isAtLeast:
      isCutOff ||
      (usd === null &&
        requests.some(
          ({ cost, tokens }) => cost === null && tokens.input === null && tokens.output === null,
        )),
  };
}
