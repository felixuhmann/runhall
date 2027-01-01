import { defaultLimits } from "@company/computer/container";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import type { Database } from "../../database/database.ts";
import { enter, enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { Docker } from "../../platform/docker.ts";
import { agentFor } from "../agents/agents.service.ts";
import type { RunContext } from "../tools/tool.ts";
import type { Place } from "./computers.repository.ts";
import { dockerName } from "./docker.rules.ts";
import type { ComputerOptions } from "./docker.rules.ts";

export const isAway = (error: unknown) => error instanceof Error && error.name === "DockerAway";

/** With the limits that the image is made for. */
export const computerOptions = (
  chosen: Pick<ComputerOptions, "image" | "awake">,
): ComputerOptions => ({
  ...chosen,
  limits: defaultLimits,
  patience: 10 * 60_000,
  rest: 60,
  turn: 120_000,
});

/** What a worker needs to run computers. */
export interface Host extends Runtime {
  docker: Docker;
  computers: ComputerOptions;
  /** Hears every second that as many are awake as may be, and that this one waits. */
  onFull?: () => Promise<void>;
}

export const hostOf = (runtime: Runtime): Host | null =>
  runtime.docker && runtime.computers
    ? { ...runtime, docker: runtime.docker, computers: runtime.computers }
    : null;

/** A thread of an agent, and with whose access it works. */
export interface AgentThread {
  workspaceId: string;
  agentId: string;
  conversationId: string;
  reader: Reader;
}

/** All threads of a public agent share one computer, also those that only one person sees. */
export const placeOf = ({ workspaceId, agentId, reader }: AgentThread): Place => ({
  workspaceId,
  agentId,
  userId: "userId" in reader ? reader.userId : null,
});

/** Every transaction about a computer enters as whoever works on it, while they can use the agent. */
export const atPlace = <T>(
  database: Database,
  { workspaceId, agentId, userId }: Place,
  work: (records: WorkspaceRecords) => Promise<T>,
): Promise<T> =>
  userId === null
    ? enterAs(database, workspaceId, { agentId, privateTo: null }, ({ records }) => work(records))
    : enter(database, { userId, workspaceId }, async (entry) => {
        await agentFor(entry, agentId);
        return work(entry.records);
      });

/** For what belongs to the thread, such as its files. Nobody but its reader sees an Only me thread. */
export const inThread = <T>(
  database: Database,
  thread: AgentThread,
  work: (records: WorkspaceRecords) => Promise<T>,
): Promise<T> =>
  "userId" in thread.reader
    ? atPlace(database, placeOf(thread), work)
    : enterAs(database, thread.workspaceId, thread.reader, ({ records }) => work(records));

/**
 * Removes what is left in Docker of computers that no longer exist. It compares with the database
 * each time, so it does not matter why one is gone or whether Docker was there at that moment. The
 * list from Docker comes first, because a computer has its row before anything of it is in Docker.
 */
export async function removeLeftovers({ database, docker }: Pick<Host, "database" | "docker">) {
  const dockerLabel = await database.installation.dockerLabel();
  if (dockerLabel === null) {
    return;
  }
  const ids = await docker.labelled({ "runhall.installation": dockerLabel }, "runhall.computer");
  const existing = await database.computers.existing(ids);
  for (const id of ids.filter((it) => !existing.has(it))) {
    await docker.removeAll(dockerName(id));
  }
}

export const onComputer = ({ runtime }: RunContext) => hostOf(runtime) !== null;

/** For a call of a tool offered on this computer. */
export function placeIn({ runtime, reader, job, agentId }: RunContext): {
  host: Host;
  thread: AgentThread;
} {
  const host = hostOf(runtime);
  if (!host) {
    throw new Error("Only a server with computers has these tools");
  }
  const { workspaceId, conversationId } = job;
  return { host, thread: { workspaceId, conversationId, agentId, reader } };
}
