import type { Transaction } from "@company/db";
import type { Reader } from "./database.ts";

export async function threadReader(
  tx: Transaction,
  conversationId: string,
): Promise<Reader | null> {
  const [thread] = await tx.$queryRaw<
    Array<
      { agentId: string } & (
        | { agentKind: "public"; privateTo: string | null }
        | { agentKind: "private"; privateTo: string }
      )
    >
  >`SELECT * FROM thread_reader(${conversationId}::uuid)`;
  if (!thread) {
    return null;
  }
  return thread.agentKind === "public"
    ? { agentId: thread.agentId, privateTo: thread.privateTo }
    : { userId: thread.privateTo, signsAs: thread.agentId };
}
