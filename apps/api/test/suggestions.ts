import { api } from "@company/shared";
import type { CreateRoutineInput, RoutineSuggestion } from "@company/shared";
import { outcome, read, untilRun } from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { ask, FRIDAY, PLAIN } from "./routines.ts";
import type { Office, ToolCall } from "./routines.ts";

// What the tests share about routines that an agent proposes.

export const NAME = "Quiet deals";
export const suggest = (input: object = {}): ToolCall => ({
  name: "suggest_routine",
  input: { name: NAME, instruction: PLAIN, when: [FRIDAY], ...input },
});
export const inOffice = ({ workspaceId }: Office) => ({ workspaceId });
/** What the lines of a thread say about its suggestions, and why there is none. */
export const suggestedIn = async (who: Person, target: Target) =>
  (await read(who, target)).events.flatMap((event) =>
    event.kind === "result" && event.change?.kind === "suggestion" ? [event.change] : [],
  );
/** The agent suggests this in a new thread. */
export async function propose(
  who: Person,
  at: Office,
  input: object = {},
  setting?: Parameters<typeof ask>[3],
) {
  const target = await ask(who, at, [suggest(input)], setting);
  await untilRun(who, target, "complete");
  const [change] = await suggestedIn(who, target);
  if (!change) {
    throw new Error("The agent did not call the tool");
  }
  return { target, text: change.text, id: change.suggestion?.id ?? "" };
}
export const listed = (who: Person, at: Office) =>
  who.ask(api.routines.listSuggestions, inOffice(at), null);
export const suggestion = (who: Person, at: Office, suggestionId: string) =>
  who.ask(api.routines.readSuggestion, { ...inOffice(at), suggestionId }, null);
export const dismiss = (who: Person, at: Office, suggestionId: string) =>
  who.ask(api.routines.dismissSuggestion, { ...inOffice(at), suggestionId }, null);
/** What Add sends, and what the form sends after someone changed it. */
export const adding = (
  { id, agent, content }: RoutineSuggestion,
  more: Partial<CreateRoutineInput> = {},
): CreateRoutineInput => {
  const { answersHere: _, ...choices } = content;
  return { ...choices, id, agentId: agent.id, ...more };
};
export const add = async (
  who: Person,
  at: Office,
  id: string,
  more?: Partial<CreateRoutineInput>,
) => who.ask(api.routines.create, inOffice(at), adding(await suggestion(who, at, id), more));
export const answerTo = (who: Person, at: Office, input: CreateRoutineInput) =>
  outcome(who.call(api.routines.create, inOffice(at), input));
export const routinesOf = (who: Person, at: Office) =>
  who.ask(api.routines.list, inOffice(at), null);
