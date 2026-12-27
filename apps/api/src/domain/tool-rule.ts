import type { ToolRule } from "@company/shared";

/** What an editor of the agent chose for a tool. */
export interface SavedRule {
  tool: string;
  rule: ToolRule;
}

/** What someone allowed on a card: for one person, for one thread, or with neither for everyone. */
export interface Grant {
  tool: string;
  userId: string | null;
  conversationId: string | null;
}

/** Where a call is made: for whom, in a private agent, and in which thread and those above it. */
export interface Place {
  userId: string | null;
  threads: ReadonlyArray<string>;
}

/** Off and On hold for everyone. Only Ask leaves room for what someone allowed. */
export function effectiveRule(
  rule: ToolRule,
  grants: ReadonlyArray<Omit<Grant, "tool">>,
  { userId, threads }: Place,
): ToolRule {
  const isAllowedHere = grants.some((it) =>
    it.conversationId === null
      ? it.userId === null || it.userId === userId
      : threads.includes(it.conversationId),
  );
  return rule === "ask" && isAllowedHere ? "on" : rule;
}
