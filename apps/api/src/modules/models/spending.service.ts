import { ownUsage, spending } from "@company/shared";
import type { OwnUsage, Spending, SpendingInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { budgetOf } from "./models.service.ts";
import { byUse, lastMonths, totalOf, totalsBy } from "./spending.rules.ts";

type MonthRow = Awaited<ReturnType<WorkspaceRecords["usage"]["byMonth"]>>[number];

function monthsUntilNow(asked: string | null) {
  const months = lastMonths(new Date());
  const month = asked ?? months.at(-1);
  if (month === undefined || !months.includes(month)) {
    throw new Problem("invalid");
  }
  return { months, month, since: months[0] ?? month };
}

/** The providers there are now, with what was used of their budgets. Only the owner can read them. */
const providersOf = ({ records: { actingAs, models }, workspace }: Entry) =>
  actingAs(workspace.ownerId, async () => {
    const providers = [];
    for (const connection of await models.connections()) {
      const budget = budgetOf(connection);
      providers.push({
        id: connection.id,
        name: connection.name,
        month: budget && { budget, used: await models.used(connection.id) },
      });
    }
    return providers;
  });

async function weekOf({ models }: WorkspaceRecords, personId: string) {
  const budget = await models.budgetOf(personId);
  return budget && { budget, used: await models.usedBy(personId) };
}

/** `personIds` is null for everyone, and `rows` has nobody else. */
async function reportOf(
  { usage: records }: WorkspaceRecords,
  { months, month }: ReturnType<typeof monthsUntilNow>,
  personIds: Array<string> | null,
  rows: Array<MonthRow>,
  providers: Array<{ id: string; name: string }>,
) {
  const used = await records.byModel(month, personIds);
  const agents = await records.actors(used.flatMap(({ agentId }) => agentId ?? []));
  const names = new Map(providers.map(({ id, name }) => [id, name]));
  const nameOf = (row: (typeof used)[number]) => names.get(row.connectionId) ?? row.provider;
  return {
    month,
    months: months.map((each) => ({
      month: each,
      usage: totalOf(rows.filter((row) => row.month === each)),
    })),
    agents: byUse(
      totalsBy(used, ({ agentId }) => agentId).map(({ first: { agentId }, usage }) => ({
        agent: agentId && { id: agentId, ...agents.get(agentId) },
        usage,
      })),
    ),
    providers: byUse(
      totalsBy(used, ({ connectionId }) => connectionId).map(({ first, usage }) => ({
        id: first.connectionId,
        name: nameOf(first),
        isRemoved: !names.has(first.connectionId),
        usage,
      })),
    ),
    models: byUse(
      totalsBy(used, ({ connectionId, model }) => `${connectionId}/${model}`).map(
        ({ first, usage }) => ({
          providerId: first.connectionId,
          provider: nameOf(first),
          name: first.model,
          usage,
        }),
      ),
    ),
  };
}

/** Null for everyone. */
function chosen(
  whose: SpendingInput["whose"],
  people: Array<{ id: string }>,
  roles: Array<{ id: string; memberIds: Array<string> }>,
): Array<string> | null {
  if (whose.kind === "everyone") {
    return null;
  }
  const personIds =
    whose.kind === "role"
      ? roles.find(({ id }) => id === whose.id)?.memberIds
      : people.some(({ id }) => id === whose.id) && [whose.id];
  if (!personIds) {
    throw new Problem("not_found");
  }
  return personIds;
}

export function readSpending(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { month: asked, whose }: SpendingInput,
): Promise<Spending> {
  const request = { userId: actor.id, workspaceId, isSnapshot: true } as const;
  return enter(database, { ...request, action: "spending.read" }, async (entry) => {
    const { records } = entry;
    const time = monthsUntilNow(asked);
    const rows = await records.usage.byMonth(time.since, null);
    const usageOf = (isTheirs: (personId: string) => boolean) =>
      totalOf(rows.filter((row) => row.month === time.month && isTheirs(row.personId)));

    const names = new Map(
      (await records.members.list()).map(({ userId, user }) => [userId, user.name] as const),
    );
    const left = await records.usage.actors(
      rows.flatMap(({ personId }) => (names.has(personId) ? [] : [personId])),
    );
    const people = [];
    for (const [id, name] of names) {
      people.push({ id, name, isMember: true, week: await weekOf(records, id) });
    }
    for (const [id, { name }] of left) {
      people.push({ id, name, isMember: false, week: null });
    }
    const roles = await records.readRoles.all();
    const withRole = new Set(roles.flatMap(({ memberIds }) => memberIds));

    const personIds = chosen(whose, people, roles);
    const budgets = await providersOf(entry);
    const theirs = rows.filter(({ personId }) => personIds?.includes(personId) ?? true);
    return spending.parse({
      report: await reportOf(records, time, personIds, theirs, budgets),
      people: byUse(
        people.map((person) => ({ ...person, usage: usageOf((id) => id === person.id) })),
      ),
      roles: byUse(
        roles.map((role) => ({ ...role, usage: usageOf((id) => role.memberIds.includes(id)) })),
      ),
      withoutRole: usageOf((id) => !withRole.has(id)),
      budgets,
    });
  });
}

export function readOwnUsage(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  asked: string | null,
): Promise<OwnUsage> {
  const request = { userId: actor.id, workspaceId, isSnapshot: true };
  return enter(database, request, async (entry) => {
    const { records } = entry;
    const time = monthsUntilNow(asked);
    const own = [actor.id];
    const rows = await records.usage.byMonth(time.since, own);
    const providers = await providersOf(entry);
    return ownUsage.parse({
      report: await reportOf(records, time, own, rows, providers),
      week: await weekOf(records, actor.id),
      usedUp: providers.flatMap(({ name, month }) =>
        month && month.used[month.budget.unit] >= month.budget.amount ? [name] : [],
      ),
    });
  });
}
