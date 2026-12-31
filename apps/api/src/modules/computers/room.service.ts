import { setTimeout as sleep } from "node:timers/promises";
import type { Docker } from "../../platform/docker.ts";
import { sendTo, statusOf } from "./computer.client.ts";
import { dockerName } from "./docker.rules.ts";
import type { Host } from "./host.service.ts";

/** The IDs of the others that are awake. */
export const othersAwake = async (docker: Docker, dockerLabel: string, id: string) =>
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
export async function untilRoom(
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
