import type { Computer } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { agentFor } from "../agents/agents.service.ts";
import { statusOf } from "./computer.client.ts";
import type { Place } from "./computers.repository.ts";

interface Target {
  workspaceId: string;
  agentId: string;
}

/** The computer that this person works on. Refuses whoever cannot use the agent. */
async function placeFor(entry: Entry, actor: Actor, target: Target): Promise<Place> {
  const { kind } = await agentFor(entry, target.agentId);
  return { ...target, userId: kind === "public" ? null : actor.id };
}

/** Asks the computer itself whether it is awake, after the transaction. */
async function look(
  runtime: Runtime,
  row: Awaited<ReturnType<Entry["records"]["computers"]["find"]>>,
): Promise<Computer> {
  if (!runtime.computers) {
    return { state: "unavailable" };
  }
  if (row?.problem === "lost") {
    return { state: "lost" };
  }
  const seen = row?.port && (await statusOf(runtime, { id: row.id, port: row.port }));
  if (seen) {
    return { state: "awake", homeBytes: seen.homeBytes };
  }
  const problem = row?.problem ?? null;
  return row?.askedAt ? { state: "waking", problem } : { state: "asleep", problem };
}

export async function readComputer(
  runtime: Runtime,
  actor: Actor,
  target: Target,
): Promise<Computer> {
  const { workspaceId } = target;
  const row = await enter(
    runtime.database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async (entry) => entry.records.computers.find(await placeFor(entry, actor, target)),
  );
  return look(runtime, row);
}

/** `isEmpty` gives a lost computer an empty home folder first. Any other computer stays as it is. */
async function askToWake(runtime: Runtime, actor: Actor, target: Target, isEmpty: boolean) {
  const { database } = runtime;
  const { workspaceId } = target;
  await database.queue.ready();
  const row = await enter(
    database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async (entry) => {
      const place = await placeFor(entry, actor, target);
      const { computers } = entry.records;
      const isLost = (await computers.find(place))?.problem === "lost";
      if (runtime.computers && (isEmpty ? await computers.forgetHome(place) : !isLost)) {
        await computers.askToWake(place);
      }
      return computers.find(place);
    },
  );
  return look(runtime, row);
}

export const wakeComputer = (runtime: Runtime, actor: Actor, target: Target): Promise<Computer> =>
  askToWake(runtime, actor, target, false);

export const resetComputer = (runtime: Runtime, actor: Actor, target: Target): Promise<Computer> =>
  askToWake(runtime, actor, target, true);
