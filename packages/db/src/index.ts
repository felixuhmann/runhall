import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.ts";
import type { Prisma } from "./generated/client.ts";

export { Prisma } from "./generated/client.ts";
export type Database = PrismaClient;
export type Transaction = Prisma.TransactionClient;

/** Whose access a transaction has, and the one workspace it may touch. */
export interface Scope {
  userId?: string;
  /** Who signs what it writes, when that is an agent working for `userId`. */
  actorId?: string;
  workspaceId?: string;
}

/**
 * Every connection switches to the company_app role, which cannot bypass row-level security.
 * Tenant tables return nothing until a query runs inside `inScope`.
 */
export function connect(connectionString: string): Database {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, options: "-c role=company_app" }),
  });
}

/** Until the transaction ends or enters another one. */
export async function enterScope(
  tx: Transaction,
  { userId = "", actorId = userId, workspaceId = "" }: Scope,
): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true), set_config('app.actor_id', ${actorId}, true), set_config('app.workspace_id', ${workspaceId}, true)`;
}

/** Runs `work` in one transaction whose row-level security scope ends with it. */
export function inScope<T>(
  db: Database,
  scope: Scope,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await enterScope(tx, scope);
    return work(tx);
  });
}
