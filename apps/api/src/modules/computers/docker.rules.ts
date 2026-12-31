import { createHash, hkdfSync } from "node:crypto";
import { BlockList } from "node:net";
import type { NetworkInterfaceInfo } from "node:os";
import type { defaultLimits } from "@company/computer/container";

/** What the container, the volume and the network of a computer are called in Docker. */
export const dockerName = (id: string) => "runhall-" + id;

/** Marks everything of an installation in Docker. Its value is the ID of the computer. */
export const labelsOf = (dockerLabel: string, id: string) => ({
  "runhall.installation": dockerLabel,
  "runhall.computer": id,
});

/** The key of its control server. It is worked out each time, so nobody can read it anywhere. */
export const computerKey = (secret: string, id: string) =>
  Buffer.from(hkdfSync("sha256", secret, id, "runhall computer key", 32)).toString("hex");

/** A container whose fingerprint differs from this was made from something else, and is replaced. */
export const fingerprintOf = (options: object) =>
  createHash("sha256").update(JSON.stringify(options)).digest("hex");

/**
 * A small network of its own for each computer. Docker would hand out large ones and run out after
 * about 30. These addresses are reserved for tests of network devices, so nothing else uses them.
 * Another try gives another network, because two computers can come to the same one.
 */
export function subnetOf(id: string, attempt: number): string {
  const block = createHash("sha256").update(`${id} ${attempt}`).digest().readUInt16BE(0) >> 3;
  return `198.18.${block >> 5}.${(block & 31) << 3}/29`;
}

/** What the image closes by itself, in packages/computer/image/entrypoint.sh. */
const closed = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
] as const) {
  closed.addSubnet(address, prefix);
}

/**
 * The public addresses of this server, which a computer must not reach. The private ones are closed
 * anyway, and they change with every network in Docker, which would replace each container.
 */
export const publicAddresses = (
  interfaces: Record<string, Array<Pick<NetworkInterfaceInfo, "family" | "address">> | undefined>,
) =>
  Object.values(interfaces)
    .flatMap((addresses) => addresses ?? [])
    .flatMap(({ family, address }) =>
      family === "IPv4" && !closed.check(address) ? [address] : [],
    )
    .toSorted();

export interface ComputerOptions {
  /** The name of the image in Docker. */
  image: string;
  /** How many computers may be awake at once. */
  awake: number;
  limits: typeof defaultLimits;
  /** Milliseconds a computer waits for another one to fall asleep when too many are awake. */
  patience: number;
  /** Seconds without use after which one is sent to sleep for another that waits. */
  rest: number;
  /** Milliseconds that Docker gets to put one computer together, while all others wait. */
  turn: number;
}
