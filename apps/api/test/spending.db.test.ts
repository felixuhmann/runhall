import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { SpendingInput, Usage } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  connectModels,
  found,
  join,
  later,
  outcome,
  person,
  problem,
  setPersonBudget,
  unrestricted,
} from "./harness.ts";
import type { Person } from "./harness.ts";

/** Mira owns the workspace, Ana is an admin and Sam a member. */
let mira: Person;
let ana: Person;
let sam: Person;
beforeAll(async () => {
  [mira, ana, sam] = await Promise.all([person("Mira"), person("Ana"), person("Sam")]);
});

const EVERYONE = { kind: "everyone" } as const;
/** A Saturday. The week began on Monday 14 December. */
const NOW = "2026-12-19T12:00:00Z";
const on = <T>(moment: string, act: () => Promise<T>) =>
  later(Date.parse(moment) - Date.now(), act);

async function team() {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, ana, "admin");
  await join(mira, workspaceId, sam);
  const hosted = await connectModels(mira, workspaceId, { name: "Hosted" });
  const add = (
    who: Person,
    day: string,
    { cost = 0, tokensIn = 0, tokensOut = 0, tokensWithoutPrice = 0 }: Partial<Usage>,
    of: Partial<{
      agentId: string;
      connectionId: string;
      connectionName: string;
      model: string;
    }> = {},
  ) =>
    unrestricted((tx) =>
      tx.modelUsage.create({
        data: {
          workspaceId,
          day: new Date(day),
          personId: who.id,
          connectionId: hosted,
          connectionName: "Hosted",
          model: "works",
          ...of,
          cost,
          tokensIn,
          tokensOut,
          tokensWithoutPrice,
        },
      }),
    );
  const agent = async (who: Person, name: string) => {
    const agentId = randomUUID();
    const made = { name, face: "📊", instructions: "Help.", model: null, skillIds: [] };
    await who.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      { ...made, access: { kind: "private" } },
    );
    return agentId;
  };
  const role = async (name: string, ...holders: Array<Person>) => {
    const roleId = randomUUID();
    const memberIds = holders.map(({ id }) => id);
    await mira.ask(
      endpoints.saveReadRole,
      { workspaceId, roleId },
      { name, unrestricted: false, memberIds },
    );
    return roleId;
  };
  const asking = (who: Person, input: Partial<SpendingInput> = {}) =>
    outcome(
      who.call(api.spending.read, { workspaceId }, { month: null, whose: EVERYONE, ...input }),
    );
  const spending = (who: Person, input: Partial<SpendingInput> = {}) =>
    who.ask(api.spending.read, { workspaceId }, { month: null, whose: EVERYONE, ...input });
  const own = (who: Person, month: string | null = null) =>
    who.ask(api.spending.readOwn, { workspaceId }, { month });
  return { workspaceId, hosted, add, agent, role, asking, spending, own };
}

const costs = (entries: Array<{ name: string; usage: Usage }>) =>
  Object.fromEntries(entries.map(({ name, usage }) => [name, usage.cost]));
const monthOf = (report: { month: string; months: Array<{ month: string; usage: Usage }> }) =>
  report.months.find(({ month }) => month === report.month)?.usage;

describe("spending", () => {
  it("counts someone with two roles in both, and once in the total", async () => {
    const { add, role, spending } = await team();
    await role("Sales", ana);
    const finance = await role("Finance", ana);
    await add(ana, "2026-12-02", { cost: 6 });
    await add(ana, "2026-12-15", { cost: 4 });
    await add(sam, "2026-12-15", { cost: 2 });
    await on(NOW, async () => {
      const { report, people, roles, withoutRole } = await spending(ana);
      expect(monthOf(report)?.cost).toBe(12);
      expect(costs(roles)).toEqual({ Sales: 10, Finance: 10 });
      expect(withoutRole.cost).toBe(2);
      expect(costs(people)).toEqual({ [ana.name]: 10, [sam.name]: 2, [mira.name]: 0 });

      // A filter narrows down the report and leaves the comparison as it is.
      const filtered = await spending(ana, { whose: { kind: "role", id: finance } });
      expect(monthOf(filtered.report)?.cost).toBe(10);
      expect(filtered.report.providers.map(({ usage }) => usage.cost)).toEqual([10]);
      expect(filtered.people).toEqual(people);
      const ofSam = await spending(ana, { whose: { kind: "person", id: sam.id } });
      expect(monthOf(ofSam.report)?.cost).toBe(2);
      expect(ofSam.report.models.map(({ usage }) => usage.cost)).toEqual([2]);
    });
  });

  it("shows a role that nobody holds as unused", async () => {
    const { add, role, spending } = await team();
    const empty = await role("Empty");
    await add(sam, "2026-12-15", { cost: 2 });
    await on(NOW, async () => {
      const { report, roles } = await spending(mira, { whose: { kind: "role", id: empty } });
      expect(monthOf(report)?.cost).toBe(0);
      expect(report.agents).toEqual([]);
      expect(costs(roles)).toEqual({ Empty: 0 });
    });
  });

  it("splits a calendar month in UTC and keeps empty months", async () => {
    const { add, asking, spending } = await team();
    await add(sam, "2025-12-31", { cost: 100 });
    await add(sam, "2026-01-01", { cost: 1 });
    await add(sam, "2026-11-30", { cost: 3 });
    await add(sam, "2026-12-01", { cost: 5 });
    await add(sam, "2026-12-19", { cost: 7 });
    await on(NOW, async () => {
      const { report } = await spending(mira);
      expect(report.month).toBe("2026-12");
      expect(report.months.map(({ month }) => month)).toEqual(
        Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, "0")}`),
      );
      expect(report.months.map(({ usage }) => usage.cost)).toEqual([
        1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 12,
      ]);
      expect(report.agents).toMatchObject([{ agent: null, usage: { cost: 12 } }]);
      const november = await spending(mira, { month: "2026-11" });
      expect(november.report.agents).toMatchObject([{ usage: { cost: 3 } }]);
      expect(costs(november.people)[sam.name]).toBe(3);
      for (const month of ["2025-12", "2027-01"]) {
        await expect(asking(mira, { month })).resolves.toEqual(problem(400, "invalid"));
      }
    });
    await on("2027-01-01T00:00:00Z", async () => {
      const { report } = await spending(mira);
      expect(report.month).toBe("2027-01");
      expect(report.agents).toEqual([]);
      expect(monthOf(report)?.cost).toBe(0);
    });
  });

  it("keeps tokens without a price beside the cost", async () => {
    const { add, spending } = await team();
    await add(sam, "2026-12-15", { cost: 2, tokensIn: 10, tokensOut: 5 });
    const unpriced = { cost: 0, tokensIn: 700, tokensOut: 30, tokensWithoutPrice: 730 };
    await add(sam, "2026-12-15", unpriced, { model: "local" });
    await on(NOW, async () => {
      const { report } = await spending(mira);
      expect(monthOf(report)).toEqual({
        cost: 2,
        tokensIn: 710,
        tokensOut: 35,
        tokensWithoutPrice: 730,
      });
      expect(report.models).toMatchObject([
        { name: "works", usage: { cost: 2, tokensWithoutPrice: 0 } },
        { name: "local", usage: unpriced },
      ]);
    });
  });

  it("still names who left, deleted agents and removed providers", async () => {
    const { workspaceId, hosted, add, agent, asking, spending } = await team();
    const [kept, deleted] = [await agent(sam, "Kept"), await agent(sam, "Deleted")];
    const removed = { connectionId: randomUUID() };
    await add(
      sam,
      "2026-12-02",
      { cost: 1 },
      { ...removed, connectionName: "Old name", model: "alpha" },
    );
    await add(sam, "2026-12-03", { cost: 2 }, { ...removed, connectionName: "Gone" });
    await add(sam, "2026-12-03", { cost: 5 }, { agentId: deleted, connectionName: "Before" });
    await add(sam, "2026-12-03", { cost: 4 }, { agentId: kept });
    await sam.ask(endpoints.deleteAgent, { workspaceId, agentId: deleted }, null);
    // Ana left too, and used nothing in the last 12 months.
    await add(ana, "2025-12-31", { cost: 9 });
    for (const { id: userId } of [sam, ana]) {
      await mira.ask(endpoints.removeMember, { workspaceId, userId }, null);
    }
    await on(NOW, async () => {
      const { report, people, withoutRole } = await spending(mira);
      expect(report.agents.map(({ agent: of, usage }) => [of?.name, usage.cost])).toEqual([
        ["Deleted", 5],
        ["Kept", 4],
        [undefined, 3],
      ]);
      // The one that is there goes by its name of today, and the other by its last.
      expect(report.providers).toMatchObject([
        { id: hosted, name: "Hosted", isRemoved: false, usage: { cost: 9 } },
        { id: removed.connectionId, name: "Gone", isRemoved: true, usage: { cost: 3 } },
      ]);
      expect(report.models.map(({ name, provider }) => [name, provider])).toEqual([
        ["works", "Hosted"],
        ["works", "Gone"],
        ["alpha", "Gone"],
      ]);
      expect(people).toMatchObject([
        { name: sam.name, isMember: false, week: null },
        { name: mira.name, isMember: true },
      ]);
      expect(withoutRole.cost).toBe(12);
      const whose = { kind: "person", id: sam.id } as const;
      expect(monthOf((await spending(mira, { whose })).report)?.cost).toBe(12);
      for (const kind of ["person", "role"] as const) {
        await expect(asking(mira, { whose: { kind, id: randomUUID() } })).resolves.toEqual(
          problem(404, "not_found"),
        );
      }
    });
  });

  it("shows budgets for now, whatever month and person someone looks at", async () => {
    const { workspaceId, hosted, add, spending } = await team();
    await setPersonBudget(ana, workspaceId, sam, { unit: "usd", amount: 20 });
    await mira.ask(
      api.models.setBudget,
      { workspaceId, connectionId: hosted },
      { budget: { unit: "usd", amount: 50 } },
    );
    await add(sam, "2026-11-15", { cost: 100 });
    await add(sam, "2026-12-02", { cost: 6 });
    await add(sam, "2026-12-14", { cost: 2 });
    await add(ana, "2026-12-14", { cost: 1 });
    await on(NOW, async () => {
      for (const who of [mira, ana]) {
        for (const input of [
          {},
          { month: "2026-11" },
          { whose: { kind: "person", id: ana.id } as const },
        ]) {
          const { people, budgets } = await spending(who, input);
          expect(people.find(({ id }) => id === sam.id)?.week).toEqual({
            budget: { unit: "usd", amount: 20 },
            used: { usd: 2, tokens: 0 },
          });
          expect(people.find(({ id }) => id === ana.id)?.week).toBeNull();
          expect(budgets).toEqual([
            {
              id: hosted,
              name: "Hosted",
              month: { budget: { unit: "usd", amount: 50 }, used: { usd: 9, tokens: 0 } },
            },
          ]);
        }
      }
    });
  });
});

describe("your usage", () => {
  it("is about the caller alone, with their budget and what stops them", async () => {
    const { workspaceId, hosted, add, agent, own } = await team();
    const [ofSam, ofAna] = [await agent(sam, "Of Sam"), await agent(ana, "Of Ana")];
    await add(sam, "2026-12-15", { cost: 2, tokensIn: 10 }, { agentId: ofSam });
    await add(ana, "2026-12-15", { cost: 10 }, { agentId: ofAna });
    await add(mira, "2026-11-15", { cost: 7 });
    await setPersonBudget(ana, workspaceId, sam, { unit: "usd", amount: 20 });
    await on(NOW, async () => {
      const { report, week, usedUp } = await own(sam);
      expect(monthOf(report)).toMatchObject({ cost: 2, tokensIn: 10 });
      expect(report.agents).toMatchObject([{ agent: { name: "Of Sam" }, usage: { cost: 2 } }]);
      expect(report.providers).toMatchObject([{ name: "Hosted", usage: { cost: 2 } }]);
      expect(week).toMatchObject({ budget: { amount: 20 }, used: { usd: 2 } });
      expect(usedUp).toEqual([]);

      // The owner and admins could read all rows, and here they still get only their own.
      expect(monthOf((await own(ana)).report)?.cost).toBe(10);
      expect((await own(mira, "2026-11")).report.months.map(({ usage }) => usage.cost)).toEqual([
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7, 0,
      ]);
      expect((await own(mira)).week).toBeNull();

      // What everyone used of the provider counts, so it stops Sam too.
      await mira.ask(
        api.models.setBudget,
        { workspaceId, connectionId: hosted },
        { budget: { unit: "usd", amount: 12 } },
      );
      expect((await own(sam)).usedUp).toEqual(["Hosted"]);
    });
  });

  it("is all that a member gets", async () => {
    const { add, asking } = await team();
    await add(ana, "2026-12-15", { cost: 10 });
    for (const whose of [EVERYONE, { kind: "person", id: sam.id } as const]) {
      await expect(asking(sam, { whose })).resolves.toEqual(problem(403, "forbidden"));
    }
    const stranger = await person("Stranger");
    await expect(asking(stranger)).resolves.toEqual(problem(404, "not_found"));
  });
});
