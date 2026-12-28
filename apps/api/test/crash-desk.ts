import { randomUUID } from "node:crypto";
import type { Transaction } from "@company/db";
import { endpoints } from "@company/shared";
import { expect, vi } from "vite-plus/test";
import { startDeviceProcess } from "./devices.ts";
import { found, helperOf, modelServer, stored } from "./harness.ts";
import type { Person } from "./harness.ts";

/** Scripted threads of this person on a computer whose runner a test can kill. */
export async function crashDesk(mira: Person, origin: string) {
  const workspaceId = await found(mira);
  const agentId = await helperOf(mira, workspaceId);
  const device = await startDeviceProcess(mira, workspaceId, {
    origin,
    model: [modelServer.origin + "/v1"],
  });
  await vi.waitFor(async () => {
    const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
    expect(devices).toHaveLength(1);
  });
  const ask = async (question: string, model = "follows") => {
    const target = { workspaceId, conversationId: randomUUID() };
    await mira.ask(endpoints.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
      model: { deviceId: device.requestId, harness: "scripted", model },
    });
    return target;
  };
  return { workspaceId, device, ask };
}

export const calls = (...steps: Array<Array<{ name: string; input: object }>>) =>
  "Calls: " + JSON.stringify(steps);
export const page = (title: string) => ({
  name: "write_page",
  input: { title, body: "Costs fell.", readers: "everyone" },
});
export const titlesOf = async (workspaceId: string) =>
  (await stored(workspaceId)).revisions
    .flatMap(({ title }) => (title === "Home" ? [] : [title]))
    .toSorted();

/** For a trigger that waits as long as the test holds lock 4720. */
export const addCheckpoint = (tx: Transaction) =>
  tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN PERFORM pg_advisory_xact_lock(4720); RETURN NEW; END $$`;

/** How many wait for this transaction, or for one that does. */
export async function countWaiting(tx: Transaction) {
  const [found] = await tx.$queryRaw<[{ count: number }]>`
    WITH RECURSIVE behind AS (
      SELECT pg_backend_pid() AS pid
      UNION
      SELECT l.pid FROM pg_locks l JOIN behind ON behind.pid = ANY(pg_blocking_pids(l.pid))
      WHERE NOT l.granted
    )
    SELECT count(*)::int - 1 AS "count" FROM behind`;
  return found.count;
}
