import type { RequestCard } from "@company/shared";

/** The line above the title of a card: what its agent wants of someone. */
export function describeAsking({ kind, state, agent, asked }: RequestCard): string {
  switch (kind) {
    case "takeover":
      return `${agent.name} asked you to take over`;
    case "question":
      return `${agent.name} asks${asked ? ` ${asked}` : ""}`;
    case "approval":
      return state === "open"
        ? `${agent.name} needs your permission`
        : `${agent.name} asked for permission`;
  }
}

/** What a card is called for those who cannot see it. */
export const labelOf = ({ kind, agent, title }: RequestCard) =>
  kind === "question" ? `${agent.name} asks: ${title}` : `${agent.name}: ${title}`;

/**
 * What someone hears whose own words or decision did not count. `by` is who decided, undefined for
 * nobody. `isLate` is whether they sent a decision, and not only wrote something.
 */
export function describeUnsent({
  kind,
  by,
  isLate,
  hasWords,
}: {
  kind: RequestCard["kind"];
  by: string | undefined;
  isLate: boolean;
  hasWords: boolean;
}): string {
  if (!by) {
    return `This was closed before you decided.${hasWords ? " This was not sent:" : ""}`;
  }
  return isLate
    ? `${by} was faster, so your decision did not count.`
    : `${by} ${kind === "question" ? "answered" : "decided"} first. This was not sent:`;
}
