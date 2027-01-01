import type { ToolRule } from "@company/shared";

/** What an editor of the agent chose for a tool. */
export interface SavedRule {
  tool: string;
  rule: ToolRule;
}

/** What someone allowed on a card: for one person, one thread or one routine, or else for everyone. */
export interface Grant {
  tool: string;
  userId: string | null;
  conversationId: string | null;
  routineId: string | null;
}

/**
 * Where a call is made: for whom, in a private agent, in which thread and those above it, and for which
 * routine.
 */
export interface Place {
  userId: string | null;
  threads: ReadonlyArray<string>;
  routineId: string | null;
}

/** Off and On hold for everyone. Only Ask leaves room for what someone allowed. */
export function effectiveRule(
  rule: ToolRule,
  grants: ReadonlyArray<Omit<Grant, "tool">>,
  { userId, threads, routineId }: Place,
): ToolRule {
  const isAllowedHere = grants.some((it) => {
    if (it.conversationId !== null) {
      return threads.includes(it.conversationId);
    }
    if (it.routineId !== null) {
      return it.routineId === routineId;
    }
    return it.userId === null || it.userId === userId;
  });
  return rule === "ask" && isAllowedHere ? "on" : rule;
}

export const defaultRule = (readOnly: boolean): "on" | "ask" => (readOnly ? "on" : "ask");
