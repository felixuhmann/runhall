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

/** The device that work waits for. Null while it goes on. */
export const deviceAwaited = (waitsForDevice: boolean, device: string | null) =>
  waitsForDevice ? device : null;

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
