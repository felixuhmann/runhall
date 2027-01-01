import type { Allowance, DecideInput, RequestCard } from "@company/shared";
import { noAnswers } from "./answers.ts";
import type { AnswerDraft } from "./answers.ts";

/** What someone wrote on a card and did not send. */
export interface DecisionDraft {
  answers: AnswerDraft;
  /** Why not. Null until someone chooses Don’t allow. */
  reason: string | null;
}
export const nothingWritten: DecisionDraft = { answers: noAnswers, reason: null };

/** Everything they wrote, to read it again. */
export const wordsOf = ({ answers, reason }: DecisionDraft) =>
  [...answers.answers.map(({ text }) => text), reason ?? ""]
    .filter((text) => text.trim())
    .join("\n");

/** Whether the card was decided the way this person sent it. */
export function isCounted(
  { by, state, reason, answers }: RequestCard,
  me: string,
  sent: DecideInput,
) {
  if (by?.id !== me) {
    return false;
  }
  switch (sent.decision) {
    case "allow":
      return state === "allowed";
    case "decline":
      return state === "declined" && reason === sent.reason;
    case "answer":
      return JSON.stringify(answers) === JSON.stringify(sent.answers);
  }
}

/** What someone can allow beyond this one call. That has no limits of its own, so it says so. */
export function widerAllowances({
  agent,
  tool,
  routine,
  canAllowAlways,
  isPublic,
}: Pick<RequestCard, "agent" | "tool" | "routine" | "canAllowAlways" | "isPublic">): Array<{
  allowance: Allowance;
  title: string;
  about: string;
}> {
  const free = `“${tool}” needs no permission for anything ${agent.name} has access to`;
  return [
    {
      allowance: "thread",
      title: "Allow in this thread",
      about: `${free}, here and in the tasks of this thread.`,
    },
    ...(routine
      ? [
          {
            allowance: "routine" as const,
            title: "Allow in this routine",
            about: `${free}, in each run of “${routine.name}” and its tasks, also when its instruction changes.`,
          },
        ]
      : []),
    ...(canAllowAlways
      ? [
          {
            allowance: "always" as const,
            title: "Always allow",
            about: isPublic
              ? `${free}, for everyone who uses it.`
              : `${free}, when it works for you.`,
          },
        ]
      : []),
  ];
}
