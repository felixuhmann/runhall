import { CONTROL_PORT } from "./contract.ts";

const GIGABYTE = 1024 ** 3;

export const defaultLimits = {
  processors: 2,
  memory: 4 * GIGABYTE,
  sharedMemory: GIGABYTE,
  processes: 2048,
  sleepAfterSeconds: 30 * 60,
  takeoverSeconds: 5 * 60,
  downloadBytes: 100 * 1024 ** 2,
  downloadSeconds: 30 * 60,
};

/**
 * The body for Docker's `POST /containers/create`. `network` must be a network made for computers, not
 * Docker's default bridge: only there does Docker answer names from inside the container, and the
 * private networks around it are closed.
 */
export function containerOptions(computer: {
  image: string;
  key: string;
  /** The volume with the home folder. */
  volume: string;
  network: string;
  labels: Record<string, string>;
  /** IPv4 addresses of the server itself, which the computer must not reach. */
  closedAddresses: Array<string>;
  limits: typeof defaultLimits;
}) {
  const { limits } = computer;
  return {
    Image: computer.image,
    Labels: computer.labels,
    Env: [
      "COMPUTER_KEY=" + computer.key,
      "CLOSED_ADDRESSES=" + computer.closedAddresses.join(" "),
      "SLEEP_AFTER_SECONDS=" + limits.sleepAfterSeconds,
      "DOWNLOAD_BYTES=" + limits.downloadBytes,
      "DOWNLOAD_SECONDS=" + limits.downloadSeconds,
      "TAKEOVER_SECONDS=" + limits.takeoverSeconds,
    ],
    ExposedPorts: { [CONTROL_PORT + "/tcp"]: {} },
    StopTimeout: 15,
    HostConfig: {
      Mounts: [{ Type: "volume", Source: computer.volume, Target: "/home/agent" }],
      PortBindings: { [CONTROL_PORT + "/tcp"]: [{ HostIp: "127.0.0.1", HostPort: "" }] },
      NetworkMode: computer.network,
      RestartPolicy: { Name: "no" },
      Init: true,
      // For the entrypoint, which closes the network and gives the right up.
      CapAdd: ["NET_ADMIN"],
      NanoCpus: limits.processors * 1e9,
      Memory: limits.memory,
      MemorySwap: limits.memory,
      ShmSize: limits.sharedMemory,
      PidsLimit: limits.processes,
      LogConfig: { Type: "json-file", Config: { "max-size": "10m", "max-file": "1" } },
    },
  };
}
