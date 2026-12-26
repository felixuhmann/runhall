import type { Transaction } from "@company/db";
import type { Reader } from "./database.ts";

export async function threadReader(
  tx: Transaction,
  conversationId: string,
): Promise<Reader | null> {
  const [thread] = await tx.$queryRaw<
    Array<{ agentId: string | null; agentKind: string | null; privateTo: string | null }>
  >`SELECT * FROM thread_reader(${conversationId}::uuid)`;
  if (!thread) {
    return null;
  }
  const { agentId, agentKind, privateTo } = thread;
  if (agentId && agentKind === "public") {
    return { agentId, privateTo };
  }
  return privateTo ? { userId: privateTo, signsAs: agentId ?? privateTo } : null;
}
