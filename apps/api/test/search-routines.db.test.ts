import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { read, unrestricted, untilRead, untilRun, work } from "./harness.ts";
import type { Person } from "./harness.ts";
import { addRoutine, ask, office, remove, save, tell } from "./routines.ts";

beforeAll(async () => {
  await work();
  await work();
});

const CHASES = "Remind every customer whose invoice is overdue, and tell me who paid.";
/** It has none of the words, so only the meaning finds it. */
const CHASES_ASKED = "Who still owes us money?";

const found = async (who: Person, workspaceId: string, query: string) =>
  (await who.ask(api.search.find, { workspaceId }, { query })).routines;
const names = async (who: Person, workspaceId: string, query: string) =>
  (await found(who, workspaceId, query)).map(({ name }) => name);

describe.concurrent("the search finds a routine", () => {
  it("by its name and its instruction, and shows whose it is and why it fits", async () => {
    const at = await office();
    const { jay, workspaceId } = at;
    const id = await addRoutine(jay, at, { name: "Dunning", instruction: CHASES });
    await expect(found(jay, workspaceId, "dunning")).resolves.toMatchObject([
      { id, name: "Dunning", agent: { id: at.agentId, name: "Cleo", face: "🛟" } },
    ]);
    const [match] = await found(jay, workspaceId, "overdue");
    expect(match?.snippet).toContainEqual({ text: "overdue", hit: true });
    await untilRead();
    await expect(names(jay, workspaceId, CHASES_ASKED)).resolves.toEqual(["Dunning"]);
  });

  it("only for whoever sees it", async () => {
    const at = await office();
    const { jay, mira, workspaceId } = at;
    await addRoutine(jay, at, { name: "Dunning", instruction: CHASES });
    await addRoutine(jay, at, { name: "Dunning for all", instruction: CHASES, who: "everyone" });
    await expect(names(mira, workspaceId, "overdue")).resolves.toEqual(["Dunning for all"]);
    expect((await names(jay, workspaceId, "overdue")).toSorted()).toEqual([
      "Dunning",
      "Dunning for all",
    ]);
  });

  it("by what it is called and told now, and not in Trash until it is back", async () => {
    const at = await office();
    const { jay, workspaceId } = at;
    const id = await addRoutine(jay, at, { name: "Dunning", instruction: CHASES });
    await tell(jay, at, [
      save({ routineId: id, name: "Payments", instruction: "Count florists." }),
    ]);
    await expect(names(jay, workspaceId, "overdue")).resolves.toEqual([]);
    await expect(names(jay, workspaceId, "florists")).resolves.toEqual(["Payments"]);
    await remove(jay, at, id);
    await expect(names(jay, workspaceId, "florists")).resolves.toEqual([]);
    await jay.ask(endpoints.restoreRoutine, { workspaceId, routineId: id }, null);
    await expect(names(jay, workspaceId, "florists")).resolves.toEqual(["Payments"]);

    await remove(jay, at, id);
    const left = await unrestricted(async (tx) => {
      const trashedAt = new Date(Date.now() - 31 * 86_400_000);
      await tx.routine.updateMany({ where: { id }, data: { trashedAt } });
      await tx.$executeRaw`SELECT purge_expired_routines()`;
      return tx.passage.count({ where: { routineId: id } });
    });
    expect(left).toBe(0);
  });
});

it("gives an agent the routines that its reader sees, and shows where it looked", async () => {
  const at = await office();
  const other = await at.hire("Otto");
  const id = await addRoutine(at.jay, at, { name: "Dunning", instruction: CHASES });
  const searched = async (who: Person) => {
    const calls = [{ name: "search_pages", input: { query: "overdue" } }];
    const words = `Look ${randomUUID()}.`;
    const target = await ask(who, { ...at, agentId: other }, calls, { words });
    await untilRun(who, target, "complete");
    const { events } = await read(who, target);
    const step = events.find(({ kind }) => kind === "step");
    const { results } = await who.ask(
      api.conversations.readStepResults,
      { ...target, position: String(step?.position) },
      null,
    );
    return { result: results[0], events: JSON.stringify(events) };
  };
  // Another agent works in Only me of Jay here, and an Only me routine is there for its own agent.
  const everyones = await addRoutine(at.jay, at, {
    name: "Dunning for all",
    instruction: CHASES,
    who: "everyone",
  });
  const { result, events } = await searched(at.jay);
  expect(result).toContain(`(routine:${everyones})`);
  expect(result).not.toContain(id);
  expect(events).toContain(`"inRoutines":1`);
});
