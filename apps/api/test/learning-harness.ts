import { endpoints } from "@company/shared";
import type { ConversationEvent } from "@company/shared";
import { say, stored, untilRun } from "./harness.ts";
import type { Person, Target } from "./harness.ts";

export interface Call {
  name: string;
  input: object;
}
/** What the scripted model does with a message. */
export const doing = (...calls: Array<Call | Array<Call>>) => `Do: ${JSON.stringify(calls)}`;
/** What it does when it looks back at the thread. */
export const later = (...calls: Array<Call | Array<Call>>) => `\nLater: ${JSON.stringify(calls)}`;

export const creating = (name: string, body: string, reason = "Asked to save it"): Call => ({
  name: "create_skill",
  input: { name, description: `Writes the ${name}`, body, reason },
});
export const loading = (name: string): Call => ({ name: "load_skill", input: { name } });
export const changing = (
  name: string,
  old: string,
  next: string,
  reason = "The numbers come first",
): Call => ({ name: "change_skill", input: { name, old, new: next, reason } });

export type Learned = Extract<ConversationEvent, { kind: "learned" }>;
export const lessonsIn = (events: Array<ConversationEvent>) =>
  events.filter((event): event is Learned => event.kind === "learned");

/** Says something more in a thread and waits for the answer. */
export async function tell(asker: Person, target: Target, text: string) {
  await say(asker, target, text);
  return untilRun(asker, target, "complete");
}

export const undo = (asker: Person, target: Target, position: number | undefined) =>
  asker.call(endpoints.undoLesson, { ...target, position: String(position) }, null);

/** Every skill stored under a name, whoever may see it. */
export const skillsNamed = async (workspaceId: string, name: string) =>
  (await stored(workspaceId)).skills.filter((skill) => skill.name === name);
