import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.ts";
import type { Prisma } from "./generated/client.ts";

export { Prisma } from "./generated/client.ts";
export type Database = PrismaClient;
export type Transaction = Prisma.TransactionClient;

/**
 * Whose access a transaction has, and the one workspace it may touch. It reads as a person or as a
 * public agent, never as both. Without either, it reads nothing that belongs to someone.
 */
export type Scope = { workspaceId?: string } & (
  | {
      userId?: string;
      /** Who signs what it writes, when that is an agent working for `userId`. */
      actorId?: string;
      agentId?: never;
    }
  /** A public agent signs as itself. `privateTo` is the person whose Only me thread it works in. */
  | { agentId: string; privateTo: string | null; userId?: never }
);

/**
 * Every connection switches to the company_app role, which cannot bypass row-level security.
 * Tenant tables return nothing until a query runs inside `inScope`.
 */
export function connect(connectionString: string): Database {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, options: "-c role=company_app" }),
    // On a busy server a request waits for its turn. The defaults of 2 and 5 seconds fail it instead.
    transactionOptions: { maxWait: 15_000, timeout: 20_000 },
  });
}

/** Until the transaction ends or enters another one. */
export async function enterScope(tx: Transaction, scope: Scope): Promise<void> {
  const { workspaceId = "" } = scope;
  const [userId, agentId, privateTo, actorId] =
    scope.agentId === undefined
      ? [scope.userId ?? "", "", "", scope.actorId ?? scope.userId ?? ""]
      : ["", scope.agentId, scope.privateTo ?? "", scope.agentId];
  await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true), set_config('app.agent_id', ${agentId}, true), set_config('app.private_to', ${privateTo}, true), set_config('app.actor_id', ${actorId}, true), set_config('app.workspace_id', ${workspaceId}, true)`;
}

/**
 * Runs `work` in one transaction whose row-level security scope ends with it. With `isSnapshot` all
 * its queries see the same moment. The database then refuses writes and row locks, which could fail
 * on a row that changed since.
 */
export function inScope<T>(
  db: Database,
  scope: Scope,
  work: (tx: Transaction) => Promise<T>,
  { isSnapshot = false } = {},
): Promise<T> {
  return db.$transaction(
    async (tx) => {
      if (isSnapshot) {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      }
      await enterScope(tx, scope);
      return work(tx);
    },
    isSnapshot ? { isolationLevel: "RepeatableRead" } : {},
  );
}
