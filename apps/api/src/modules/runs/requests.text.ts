import type { AwaitedCommand } from "@company/shared";
import type { z } from "zod";
import { stoppedReceipt, toldOf } from "../computers/receipts.text.ts";
import type { cardOf, decided, made, closed } from "./requests.schemas.ts";

type Named = Omit<z.infer<typeof cardOf>, "requestId">;

/** The names of people and agents, by their ID. */
export type Names = ReadonlyMap<string, string>;
/** The name of a person or an agent, also when nobody knows it any more. */
export const nameIn = (names: Names, id: string) => names.get(id) ?? "Someone";

const NOTE = "Note from Runhall, not from a person: ";

export const handedBackMessage =
  NOTE +
  "The person who took over has handed the computer back or was idle for five minutes. Check the page and continue.";

/** Who said something for a person, as another agent reads it. */
export const agentFor = (agent: string, person: string) =>
  `Agent "${agent}", working for ${person}`;

/** One step can call a tool several times, so its name alone would not say which call is meant. */
const nameOf = ({ step, call }: Pick<Named, "step" | "call">) => `call ${call} in step ${step}`;
const withTool = (card: Named) => `${nameOf(card)} (${card.tool})`;

export const waiting = (card: Named) =>
  `Waiting for a person. Nothing was changed yet. A card shows exactly this call, as ${nameOf(card)}. If someone allows it, Runhall makes exactly this call and tells you the result, so do not make it again. Do what does not depend on it, say in your answer what is waiting, and end.`;
export const asked = (card: Named) =>
  card.tool === "ask_to_take_over"
    ? "A card asks a person to take over. End your answer. Runhall tells you when control returns."
    : `The people in this thread see your questions on a card, as ${nameOf(card)}. The answers come to you by themselves, so do not ask again. Do what does not depend on them, say in your answer what you need, and end.`;
export const decidedMeanwhile = (card: Named) =>
  `This is the same as ${nameOf(card)}, and a person decided about that one while you wrote this. What they decided comes next. Nothing was done for this call.`;
export const SWITCHED_OFF = "This tool is switched off for you. Nothing was changed.";
export const UNKNOWN =
  "This call was sent, but no answer came back. It may have worked. Runhall does not send it again. Look for its effect, or tell the person.";
export const STOPPED = "Stopped before this ran. Nothing was changed.";
export const DIFFERS =
  "What the card named has changed since, so this would do something else. Nothing was changed. Look at what is different before you try again. A new call may run without asking.";

function inWords(output: z.core.util.JSONType) {
  const told = toldOf(output);
  return typeof told === "string" ? told : JSON.stringify(told);
}

export function answersMessage(
  card: z.infer<typeof decided>,
  answers: ReadonlyArray<{ question: string; text: string }>,
  names: Names,
) {
  const by = nameIn(names, card.by);
  const who = card.for === null ? by : agentFor(by, nameIn(names, card.for));
  return [
    `${who} answered your questions of ${nameOf(card)}:`,
    ...answers.flatMap(({ question, text }) => [`Question: ${question}`, `Answer: ${text}`]),
  ].join("\n");
}

export function declinedMessage(
  card: z.infer<typeof decided>,
  reason: string | null,
  names: Names,
) {
  const who = nameIn(names, card.by);
  return `${NOTE}${who} did not allow ${withTool(card)}. Nothing was changed.${
    reason === null ? "" : ` ${who} wrote why: “${reason}”`
  } Do not reach the same result another way. Go on with what does not need it.`;
}

export function madeMessage(card: z.infer<typeof made>, names: Names) {
  const who = nameIn(names, card.by);
  const output = inWords(card.output);
  return card.hasRun
    ? `${NOTE}${who} allowed ${withTool(card)}. Runhall made exactly that call, once. Do not make it again. Its result:\n${output}`
    : `${NOTE}${who} allowed ${withTool(card)}, but it did not run. ${output}`;
}

export function closedMessage(card: z.infer<typeof closed>) {
  switch (card.because) {
    case "message":
      return `${NOTE}Your request of ${nameOf(card)} is closed, because a person wrote a message instead of answering the card. Read their message. Ask again only if you still need it.`;
    case "stopped":
      return `${NOTE}The card for ${withTool(card)} was closed by Stop. Nothing was changed.`;
    case "expired":
      return `${NOTE}The card for ${withTool(card)} expired, because the next run of the routine began or the routine ended before anyone answered. Nothing was changed.`;
    case "device_changed":
      return `${NOTE}The thread left this device. ${withTool(card)} was closed without running.`;
  }
}

export const stoppedCommandMessage = (command: AwaitedCommand) =>
  `${NOTE}A person pressed Stop while you waited for command ${command.id}. ${inWords(stoppedReceipt(command))}`;

export const stillWaitingMessage = (cards: ReadonlyArray<Named>) =>
  `${NOTE}Still waiting for a person when this summary was made: ${cards
    .map(withTool)
    .join(", ")}. Do not make these calls again.`;
