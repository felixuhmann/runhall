import { isPlanPause, requestContent } from "@company/shared";
import type { DecideInput, RunStatus, WaitReason } from "@company/shared";
import { Problem } from "../../platform/problem.ts";
import { HAND_OFFS } from "./limits.rules.ts";

/** Its plan or key must not get another request before a person says so. */
export const isPlanOut = ({ status, reason }: { status: RunStatus; reason: WaitReason | null }) =>
  status === "paused" && isPlanPause(reason);

/** `handOffs` is null when a person decided. */
export const isTooFar = (handOffs: number | null) => handOffs !== null && handOffs > HAND_OFFS;

/** One answer for each question, or nothing when they do not fit the card. */
export function answersTo({ content }: { content: unknown }, answers: Array<string>) {
  const shown = requestContent.parse(content);
  if (shown.kind !== "questions" || shown.questions.length !== answers.length) {
    return null;
  }
  return {
    saved: { state: "answered" as const, answers },
    told: {
      kind: "answer" as const,
      answers: shown.questions.map(({ question }, index) => ({
        question,
        text: answers[index] ?? "",
      })),
    },
  };
}

/** What the row and the history keep of a decision. Refuses one that does not fit the card. */
export function outcomeOf(request: { kind: string; content: unknown }, input: DecideInput) {
  if (
    request.kind === "takeover" ||
    (request.kind === "question") !== (input.decision === "answer")
  ) {
    throw new Problem("invalid");
  }
  switch (input.decision) {
    case "answer": {
      const answered = answersTo(request, input.answers);
      if (!answered) {
        throw new Problem("invalid");
      }
      return answered;
    }
    case "allow":
      return {
        saved: { state: "allowed" as const, allowance: input.allowance },
        told: { kind: "allow" as const },
      };
    case "decline":
      return {
        saved: { state: "declined" as const, reason: input.reason },
        told: { kind: "decline" as const, reason: input.reason },
      };
  }
}
