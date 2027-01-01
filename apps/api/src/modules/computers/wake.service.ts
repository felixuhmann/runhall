import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { containerOptions } from "@company/computer/container";
import type { WakeProblem } from "@company/shared";
import type { Docker } from "../../platform/docker.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { isProblem, Problem } from "../../platform/problem.ts";
import type { Wake } from "../../platform/queue.ts";
import { statusOf } from "./computer.client.ts";
import type { Place } from "./computers.repository.ts";
import type { Address } from "./computers.schemas.ts";
import {
  computerKey,
  dockerName,
  fingerprintOf,
  labelsOf,
  publicAddresses,
  subnetOf,
} from "./docker.rules.ts";
import type { Host } from "./host.service.ts";
import { atPlace, isAway } from "./host.service.ts";
import { othersAwake, untilRoom } from "./room.service.ts";

/** An awake computer, and when it got its home folder. */
export interface Awake extends Address {
  home: Date;
}

type Off = { problem: WakeProblem | "lost" };

/** How often it starts over after something changed under it, such as another worker being faster. */
const ROUNDS = 8;
const READY_MS = 60_000;
const NETWORK_TRIES = 50;

/** The computer itself, and not another one that its agent got later. */
const rowOf = (host: Host, place: Place, id: string) =>
  atPlace(host.database, place, async ({ computers }) => {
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
    await atPlace(host.database, place, ({ computers }) => computers.saveLost(id, home));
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
    await atPlace(host.database, place, ({ computers }) => computers.saveHome(id, home));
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
  const dockerLabel = await database.installation.dockerLabel();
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
          (await atPlace(host.database, place, (records) =>
            records.computers.saveAwake(id, home, port),
          ))
        ) {
          return { id, port, home };
        }
      } else if (started.problem === "too_many_awake" && Date.now() < giveUpAt) {
        await atPlace(host.database, place, (records) =>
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
  atPlace(host.database, place, async ({ computers }) => {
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
    await atPlace(host.database, place, ({ computers }) => computers.saveProblem(id, problem));
  }
  return result;
}

/**
 * Returns the computer once it answers. Throws only when whoever works on it may no longer do so,
 * when the database does not answer or when the signal aborts.
 */
export async function wake(host: Host, place: Place, signal: AbortSignal): Promise<Awake | Off> {
  const row = await atPlace(host.database, place, ({ computers }) => computers.findOrCreate(place));
  return wakeRow(host, place, row, signal);
}

/** Wakes a computer because a person asked. */
export async function wakeAsked(host: Host, { id, askedAt, ...place }: Wake, signal: AbortSignal) {
  try {
    const row = await rowOf(host, place, id);
    // Another worker did it, and was lost before it could say so.
    if (row.askedAt?.toISOString() === askedAt) {
      await wakeRow(host, place, row, signal);
      await atPlace(host.database, place, ({ computers }) =>
        computers.endAsking(id, new Date(askedAt)),
      );
    }
  } catch (error) {
    // The computer went with its agent, or with the access of its person.
    if (!isProblem(error)) {
      throw error;
    }
  }
}
