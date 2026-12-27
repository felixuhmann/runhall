import type { DecideInput, RequestCard } from "@company/shared";

/** A decision is final, so news from before it never opens a card again. */
export function mergeRequests(known: Array<RequestCard>, news: Array<RequestCard>) {
  const decided = new Map(known.flatMap((it) => (it.state === "open" ? [] : [[it.id, it]])));
  return news.map((it) => (it.state === "open" ? (decided.get(it.id) ?? it) : it));
}

/** The step a card stands under in this thread. A card of a task stands under the step that handed it over. */
export const stepIn = ({ threads }: RequestCard, threadId: string) =>
  threads.find(({ conversationId }) => conversationId === threadId)?.step;

/** A task thread can be open beside the thread where its work began, and both show the card. */
export const placeOf = (threadId: string, cardId: string) => `request-${threadId}-${cardId}`;

/** Brings a card into view and focuses it. Returns whether it is there. */
export function showCard(place: string) {
  const card = document.getElementById(place);
  card?.scrollIntoView({ block: "center" });
  card?.focus({ preventScroll: true });
  return card !== null;
}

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

/** How a card ended, before the name of who decided. Null while it is open. */
export function outcomeOf({ state, allowance, by, kind }: RequestCard): string | null {
  const name = by ? ` by ${by.name}` : "";
  switch (state) {
    case "open":
      return null;
    case "answered":
      // It also goes back by itself, when the person is gone.
      return kind === "takeover" ? `Taken over${name}, now back with the agent` : `Answered${name}`;
    case "declined":
      return `Not allowed${name}`;
    case "closed":
      return kind === "question" ? "Closed without an answer" : "Closed without a decision";
    case "allowed":
      return allowance === "thread"
        ? `Allowed${name} for one thread and its tasks`
        : allowance === "always"
          ? `Always allowed${name}`
          : `Allowed once${name}`;
  }
}

/** The choice a key picks, or undefined. Keys never allow anything. */
export function choiceOf(
  {
    key,
    repeat,
    ctrlKey,
    metaKey,
    altKey,
  }: Pick<KeyboardEvent, "key" | "repeat" | "ctrlKey" | "metaKey" | "altKey">,
  choices: Array<string>,
): string | undefined {
  return repeat || ctrlKey || metaKey || altKey || !/^[1-4]$/u.test(key)
    ? undefined
    : choices[Number(key) - 1];
}
