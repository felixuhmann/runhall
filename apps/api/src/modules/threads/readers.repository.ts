import type { Transaction } from "@company/db";
import type { Reader } from "../../database/actors.ts";

type Row = { agentId: string } & (
  | { agentKind: "public"; privateTo: string | null }
  | { agentKind: "private"; privateTo: string }
);

function toReader(row: Row | undefined): Reader | null {
  if (!row) {
    return null;
  }
  return row.agentKind === "public"
    ? { agentId: row.agentId, privateTo: row.privateTo }
    : { userId: row.privateTo, signsAs: row.agentId };
}

export async function threadReader(
  tx: Transaction,
  conversationId: string,
): Promise<Reader | null> {
  const [thread] = await tx.$queryRaw<
    Array<Row>
  >`SELECT * FROM thread_reader(${conversationId}::uuid)`;
  return toReader(thread);
}

/** Who reads in the threads that a routine opens. */
export async function routineReader(tx: Transaction, routineId: string): Promise<Reader | null> {
  const [routine] = await tx.$queryRaw<
    Array<Row>
  >`SELECT * FROM routine_reader(${routineId}::uuid)`;
  return toReader(routine);
}
