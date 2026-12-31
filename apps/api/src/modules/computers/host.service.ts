import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { containerOptions, defaultLimits } from "@company/computer/container";
import type { WakeProblem } from "@company/shared";
import {
  computerKey,
  dockerName,
  fingerprintOf,
  labelsOf,
  publicAddresses,
  subnetOf,
} from "./receipts.text.ts";
import type { ComputerOptions } from "./receipts.text.ts";
import type { Place, Wake } from "./computers.repository.ts";
import type { Reader } from "../../database/database.ts";
import type { Listener } from "../../platform/queue.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { agentFor } from "../agents/agents.service.ts";
import { endCommands, sendTo, statusOf } from "./computer.client.ts";
import type { Address } from "./computer.client.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { enter, enterAs } from "../../database/gate.ts";
import { isProblem, Problem } from "../../platform/problem.ts";
import type { Runtime } from "../../app/runtime.ts";

export interface Container {
  isRunning: boolean;
  fingerprint: string;
  /** The published port. Null while it does not run. */
  port: number | null;
}

/** What Runhall asks of Docker. Only a worker has it. Every call throws `DockerAway` without an answer. */
export interface Docker {
  /** The same Docker, which gives up when the signal aborts. */
  until: (signal: AbortSignal) => Docker;
  /** The ID behind the name of an image. Null when there is none. */
  imageId: (name: string) => Promise<string | null>;
  /** Null when there is none, and empty for one that Docker made by itself. */
  volumeLabels: (name: string) => Promise<Record<string, string> | null>;
  /** Changes nothing when it exists. */
  createVolume: (name: string, labels: Record<string, string>) => Promise<void>;
  /** Returns false when another network has these addresses. Changes nothing when it exists. */
  createNetwork: (name: string, labels: Record<string, string>, subnet: string) => Promise<boolean>;
  findContainer: (name: string) => Promise<Container | null>;
  /** Changes nothing when it exists, because another worker was faster. */
  createContainer: (name: string, fingerprint: string, options: object) => Promise<void>;
  /** Changes nothing when it runs. */
  start: (name: string) => Promise<void>;
  /** Only one that is stopped. */
  removeStopped: (name: string) => Promise<void>;
  /** The values of a label on the containers with these labels that run. */
  running: (labels: Record<string, string>, wanted: string) => Promise<Array<string>>;
  /** The values of a label on everything with these labels, whether it runs or not. */
  labelled: (labels: Record<string, string>, wanted: string) => Promise<Array<string>>;
  /** Removes the container, also while it runs, its volume and its network. */
  removeAll: (name: string) => Promise<void>;
}

export class DockerAway extends Error {
  override readonly name = "DockerAway";
}
const isAway = (error: unknown) => error instanceof Error && error.name === "DockerAway";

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

/** An awake computer, and when it got its home folder. */
export interface Awake extends Address {
  home: Date;
}

type Off = { problem: WakeProblem | "lost" };

/** How often it starts over after something changed under it, such as another worker being faster. */
const ROUNDS = 8;
const READY_MS = 60_000;
const NETWORK_TRIES = 50;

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
  { database }: Pick<Runtime, "database">,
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
  runtime: Pick<Runtime, "database">,
  thread: AgentThread,
  work: (records: WorkspaceRecords) => Promise<T>,
): Promise<T> =>
  "userId" in thread.reader
    ? atPlace(runtime, placeOf(thread), work)
    : enterAs(runtime.database, thread.workspaceId, thread.reader, ({ records }) => work(records));

/** The computer itself, and not another one that its agent got later. */
const rowOf = (host: Host, place: Place, id: string) =>
  atPlace(host, place, async ({ computers }) => {
    const row = await computers.get(id);
    if (!row) {
      throw new Problem("not_found");
    }
    return row;
  });

type Row = Awaited<ReturnType<typeof rowOf>>;

/** Null when it stopped or said nothing for a minute. */
async function untilReady(host: Host, id: string, signal: AbortSignal) {
  const deadline = Date.now() + READY_MS;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const container = await host.docker.findContainer(dockerName(id));
    if (!container?.port) {
      return null;
    }
    if (await statusOf(host, { id, port: container.port })) {
      return container.port;
    }
    await sleep(100, undefined, { signal });
  }
  return null;
}

/** Creates the container and its network, unless there is one that was made like this. */
async function prepare(
  { computers, encryptionSecret }: Host,
  docker: Docker,
  id: string,
  dockerLabel: string,
  image: string,
) {
  const name = dockerName(id);
  const labels = labelsOf(dockerLabel, id);
  const options = containerOptions({
    image,
    key: computerKey(encryptionSecret, id),
    volume: name,
    network: name,
    labels,
    closedAddresses: publicAddresses(networkInterfaces()),
    limits: computers.limits,
  });
  const fingerprint = fingerprintOf(options);
  const container = await docker.findContainer(name);
  if (container?.fingerprint === fingerprint) {
    return;
  }
  if (container) {
    await docker.removeStopped(name);
  }
  let attempt = 0;
  while (!(await docker.createNetwork(name, labels, subnetOf(id, attempt)))) {
    attempt += 1;
    if (attempt === NETWORK_TRIES) {
      throw new Error("There is no free network for a computer");
    }
  }
  await docker.createContainer(name, fingerprint, options);
}

/**
 * Whether the volume is the one that Runhall made for this computer. Docker makes an empty one by
 * itself for a container whose volume is missing, and that one has no labels.
 */
async function hasHome(docker: Docker, name: string, labels: Record<string, string>) {
  const found = await docker.volumeLabels(name);
  return Object.entries(labels).every(([label, value]) => found?.[label] === value);
}

/** The IDs of the others that are awake. */
const othersAwake = async (docker: Docker, dockerLabel: string, id: string) =>
  (await docker.running({ "runhall.installation": dockerLabel }, "runhall.computer")).filter(
    (it) => it !== id,
  );

/**
 * Sends the one to sleep that nobody has used for the longest time. Returns its ID, or null when all
 * of them were used just now. One that is in use refuses by itself.
 */
async function makeRoom(host: Host, ids: Array<string>, signal: AbortSignal) {
  const seen = await Promise.all(
    ids.map(async (id) => {
      const port = (await host.docker.findContainer(dockerName(id)))?.port;
      const status = port && (await statusOf(host, { id, port }));
      return status ? [{ id, port, idle: status.idleSeconds }] : [];
    }),
  );
  const [longest] = seen
    .flat()
    .filter(({ idle }) => idle >= host.computers.rest)
    .toSorted((a, b) => b.idle - a.idle);
  if (!longest) {
    return null;
  }
  const answer = await sendTo(host, longest, "POST", "/sleep", { signal }).catch(() => null);
  return answer?.ok ? longest.id : null;
}

/** Waits until fewer are awake than may be, or for as long as `until` allows. */
async function untilRoom(
  host: Host,
  id: string,
  dockerLabel: string,
  until: number,
  signal: AbortSignal,
) {
  let asked: string | null = null;
  // Looking takes no turn, so that whoever waits does not hold up the others.
  while (Date.now() < until) {
    const others = await othersAwake(host.docker, dockerLabel, id);
    if (others.length < host.computers.awake) {
      return;
    }
    await host.onFull?.();
    // Falling asleep takes some seconds, and one is enough.
    if (!asked || !others.includes(asked)) {
      asked = await makeRoom(host, others, signal);
    }
    await sleep(1000, undefined, { signal });
  }
}

/**
 * Does what is missing until the container runs, and returns since when it has its home folder. Any
 * worker can be lost after each step, and the next one goes on from there.
 */
async function start(
  host: Host,
  docker: Docker,
  place: Place,
  id: string,
  dockerLabel: string,
): Promise<Off | { home: Date }> {
  const name = dockerName(id);
  const labels = labelsOf(dockerLabel, id);
  const { homeCreatedAt } = await rowOf(host, place, id);
  const home = homeCreatedAt ?? new Date();
  const lose = async (): Promise<Off> => {
    await atPlace(host, place, ({ computers }) => computers.saveLost(id, home));
    return { problem: "lost" };
  };
  if (homeCreatedAt && !(await hasHome(docker, name, labels))) {
    return lose();
  }
  const others = await othersAwake(docker, dockerLabel, id);
  const container = await docker.findContainer(name);
  // An update of the image waits until it is asleep.
  if (homeCreatedAt && container?.isRunning) {
    return { home };
  }
  const image = await docker.imageId(host.computers.image);
  if (image === null) {
    return { problem: "no_image" };
  }
  if (others.length >= host.computers.awake) {
    return { problem: "too_many_awake" };
  }
  if (!homeCreatedAt) {
    // It is new, or a person chose to start empty. Nothing with this name holds anything to keep.
    await docker.removeAll(name);
    await docker.createVolume(name, labels);
    await atPlace(host, place, ({ computers }) => computers.saveHome(id, home));
  }
  await prepare(host, docker, id, dockerLabel, image);
  // From here on the container holds on to its volume. Before, someone could still remove it.
  if (!(await hasHome(docker, name, labels))) {
    await docker.removeStopped(name);
    return lose();
  }
  try {
    await docker.start(name);
  } catch (error) {
    // Such as one whose network someone removed. The next round makes another one.
    await docker.removeStopped(name);
    throw error;
  }
  return { home };
}

/**
 * Workers take turns, so that two never share a place and none removes what another one has just made.
 * When Docker says nothing, everyone who waits here for a turn hears so at once.
 */
const startInTurn = (
  host: Host,
  place: Place,
  id: string,
  dockerLabel: string,
  signal: AbortSignal,
): Promise<Off | { home: Date }> =>
  host.database.inTurn(async (held) => {
    signal.throwIfAborted();
    const limit = AbortSignal.timeout(host.computers.turn);
    const docker = host.docker.until(AbortSignal.any([signal, held, limit]));
    try {
      return await start(host, docker, place, id, dockerLabel);
    } catch (error) {
      // A call that was given up looks like a Docker that does not answer.
      signal.throwIfAborted();
      if (held.aborted) {
        throw new Error("The turn to start a computer was lost", { cause: error });
      }
      if (limit.aborted) {
        logFailure("Docker took too long to start a computer", error);
        return { problem: "docker_slow" };
      }
      throw error;
    }
  }, isAway);

async function wakeUp(
  host: Host,
  place: Place,
  id: string,
  signal: AbortSignal,
): Promise<Awake | Off> {
  const { database, computers } = host;
  const dockerLabel = await database.dockerLabel();
  if (dockerLabel === null) {
    throw new Error("Nobody has claimed this installation");
  }
  const giveUpAt = Date.now() + computers.patience;
  for (let round = 0; round < ROUNDS;) {
    signal.throwIfAborted();
    try {
      const started = await startInTurn(host, place, id, dockerLabel, signal);
      if ("home" in started) {
        const { home } = started;
        const port = await untilReady(host, id, signal);
        if (
          port !== null &&
          (await atPlace(host, place, (records) => records.computers.saveAwake(id, home, port)))
        ) {
          return { id, port, home };
        }
      } else if (started.problem === "too_many_awake" && Date.now() < giveUpAt) {
        await atPlace(host, place, (records) =>
          records.computers.saveProblem(id, "too_many_awake"),
        );
        await untilRoom(host, id, dockerLabel, giveUpAt, signal);
        continue;
      } else {
        return started;
      }
    } catch (error) {
      if (signal.aborted || isProblem(error) || isAway(error)) {
        throw error;
      }
      logFailure("A computer did not start", error);
    }
    round += 1;
  }
  return { problem: "failed" };
}

/** Where a computer answered the last time. Null when it never did, or has no home folder. */
const lastSeen = ({
  id,
  port,
  homeCreatedAt: home,
}: Pick<Row, "id" | "port" | "homeCreatedAt">): Awake | null =>
  port && home ? { id, port, home } : null;

/** Without waking it, so it can be asleep by now. */
export const findLast = (host: Host, place: Place): Promise<Awake | null> =>
  atPlace(host, place, async ({ computers }) => {
    const row = await computers.find(place);
    return row && lastSeen(row);
  });

async function wakeRow(
  host: Host,
  place: Place,
  row: Row,
  signal: AbortSignal,
): Promise<Awake | Off> {
  const { id } = row;
  const last = lastSeen(row);
  if (last && (await statusOf(host, last))) {
    return last;
  }
  const result = await wakeUp(host, place, id, signal).catch((error: unknown): Off => {
    if (signal.aborted || isProblem(error)) {
      throw error;
    }
    if (isAway(error)) {
      return { problem: "docker_away" };
    }
    logFailure("Waking a computer failed", error);
    return { problem: "failed" };
  });
  if ("problem" in result && result.problem !== "lost") {
    const { problem } = result;
    await atPlace(host, place, ({ computers }) => computers.saveProblem(id, problem));
  }
  return result;
}

/**
 * Returns the computer once it answers. Throws only when whoever works on it may no longer do so,
 * when the database does not answer or when the signal aborts.
 */
export async function wake(host: Host, place: Place, signal: AbortSignal): Promise<Awake | Off> {
  const row = await atPlace(host, place, ({ computers }) => computers.findOrCreate(place));
  return wakeRow(host, place, row, signal);
}

/** Wakes a computer because a person asked. */
async function wakeAsked(host: Host, { id, askedAt, ...place }: Wake, signal: AbortSignal) {
  try {
    const row = await rowOf(host, place, id);
    // Another worker did it, and was lost before it could say so.
    if (row.askedAt?.toISOString() === askedAt) {
      await wakeRow(host, place, row, signal);
      await atPlace(host, place, ({ computers }) => computers.endAsking(id, new Date(askedAt)));
    }
  } catch (error) {
    // The computer went with its agent, or with the access of its person.
    if (!isProblem(error)) {
      throw error;
    }
  }
}

/**
 * Removes what is left in Docker of computers that no longer exist. It compares with the database
 * each time, so it does not matter why one is gone or whether Docker was there at that moment. The
 * list from Docker comes first, because a computer has its row before anything of it is in Docker.
 */
export async function removeLeftovers({ database, docker }: Pick<Host, "database" | "docker">) {
  const dockerLabel = await database.dockerLabel();
  if (dockerLabel === null) {
    return;
  }
  const ids = await docker.labelled({ "runhall.installation": dockerLabel }, "runhall.computer");
  const existing = await database.existingComputers(ids);
  for (const id of ids.filter((it) => !existing.has(it))) {
    await docker.removeAll(dockerName(id));
  }
}

/** Wakes up to this many at once for people. */
const WAKES = 5;
const CLEANING_MS = 30_000;

/** Wakes computers for people, and removes old ones until the returned function is called. */
export async function workOnComputers(
  host: Host,
  listener: Listener,
): Promise<() => Promise<void>> {
  await listener.endings(WAKES, (ending, signal) => endCommands(host, ending, signal));
  await listener.wakes(WAKES, (asked, signal) => wakeAsked(host, asked, signal));
  const stopping = new AbortController();
  const cleaning = (async () => {
    while (!stopping.signal.aborted) {
      await removeLeftovers(host).catch((error: unknown) => {
        // Docker comes back, and this looks again.
        if (!isAway(error)) {
          logFailure("Removing old computers failed", error);
        }
      });
      await sleep(CLEANING_MS, undefined, { signal: stopping.signal }).catch(() => undefined);
    }
  })();
  return async () => {
    stopping.abort();
    await cleaning;
  };
}
