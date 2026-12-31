import { can, personBudget } from "@company/shared";
import type { Budget, PersonBudget } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";

async function budgetOf({ records, workspace }: Entry, userId: string): Promise<PersonBudget> {
  const { models } = records;
  const connections = await records.actingAs(workspace.ownerId, () => models.connections());
  return personBudget.parse({
    budget: await models.budgetOf(userId),
    used: await models.usedBy(userId),
    unpriced: connections.flatMap((connection) =>
      connection.models
        .filter(({ reportsCost }) => !reportsCost)
        .map(({ name }) => ({ provider: connection.name, model: name })),
    ),
  });
}

export function readBudget(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, userId }: { workspaceId: string; userId: string },
): Promise<PersonBudget> {
  return enter(database, { userId: actor.id, workspaceId }, async (entry) => {
    if (userId !== actor.id && !can(entry.role, "people.manage")) {
      throw new Problem("forbidden");
    }
    if (!(await entry.records.members.find(userId))) {
      throw new Problem("not_found");
    }
    return budgetOf(entry, userId);
  });
}

export function setPersonBudget(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, userId }: { workspaceId: string; userId: string },
  budget: Budget | null,
): Promise<PersonBudget> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "people.manage", lock: true },
    async (entry) => {
      const { records } = entry;
      if (!(await records.members.find(userId))) {
        throw new Problem("not_found");
      }
      await records.models.setBudgetOf(userId, budget);
      await records.workspaces.record(actor.id, {
        kind: "member.budget_changed",
        detail: { userId, isOn: budget !== null },
      });
      return budgetOf(entry, userId);
    },
  );
}
