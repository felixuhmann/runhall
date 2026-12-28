import { randomUUID } from "node:crypto";
import { DEVICE_CLOSED, DEVICE_PING_SECONDS, fromDevice } from "@company/shared";
import type { ToDevice } from "@company/shared";
import { WebSocket } from "ws";
import type { DeviceOfKey } from "../repositories/device-records.ts";
import { logFailure } from "./failure-log.ts";
import { enter } from "./gate.ts";
import { isProblem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";

/** The runner connects again after this one. */
const RESTART = 1012;

interface Held {
  device: DeviceOfKey;
  socket: WebSocket;
  hasAnswered: boolean;
}

function end(socket: WebSocket, code: number) {
  socket.close(code);
  // A computer that is gone never answers this.
  setTimeout(() => {
    socket.terminate();
  }, 1000).unref();
}

const send = (socket: WebSocket, message: ToDevice) => {
  socket.send(JSON.stringify(message));
};

function read(data: string) {
  try {
    return fromDevice.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

/**
 * The connections that this process has with computers. The database says which one counts for a
 * device, so any number of processes can do this.
 */
export function deviceSockets({ database }: Runtime) {
  const held = new Map<string, Held>();
  let seconds = 0;
  let looking: Promise<void> | undefined;
  let stopped: Promise<unknown> | undefined;

  const release = ({ workspaceId, userId, id }: DeviceOfKey, connection: string) =>
    database
      .inWorkspace({ workspaceId, userId }, ({ devices }) => devices.release(id, connection))
      .catch((error: unknown) => {
        logFailure("Releasing the connection of a device failed", error);
      });

  /** Every way to lose a device ends here, whoever removed it and in whatever process. */
  async function look() {
    const now = [...held];
    const asked = now.map(([connection, { device, hasAnswered }]) => ({
      connection,
      deviceId: device.id,
      hasAnswered,
    }));
    for (const [, one] of now) {
      one.hasAnswered = false;
    }
    const states = await database.devices.hold(asked);
    for (const [connection, { socket }] of now) {
      const state = states.get(connection) ?? "gone";
      if (state !== "held") {
        held.delete(connection);
        end(socket, state === "expired" ? RESTART : DEVICE_CLOSED[state]);
      }
    }
  }

  const timer = setInterval(() => {
    seconds += 1;
    if (seconds % DEVICE_PING_SECONDS === 0) {
      for (const { socket } of held.values()) {
        send(socket, { type: "ping" });
      }
    }
    if (looking || held.size === 0) {
      return;
    }
    looking = look()
      .catch((error: unknown) => {
        logFailure("Looking after the connections of devices failed", error);
        for (const { socket } of held.values()) {
          end(socket, RESTART);
        }
        held.clear();
      })
      .finally(() => {
        looking = undefined;
      });
  }, 1000);

  return {
    /** Takes over a connection whose key was right a moment ago. */
    async hold(device: DeviceOfKey, socket: WebSocket) {
      const connection = randomUUID();
      const { workspaceId, userId, id } = device;
      socket.on("error", () => {
        socket.terminate();
      });
      socket.on("close", () => {
        if (held.delete(connection)) {
          void release(device, connection);
        }
      });
      socket.on("message", (data: Buffer, isBinary) => {
        const one = held.get(connection);
        if (!one) {
          return;
        }
        if (isBinary || !read(data.toString())) {
          socket.terminate();
          return;
        }
        one.hasAnswered = true;
      });
      try {
        const isClaimed = await enter(database, { workspaceId, userId }, ({ records }) =>
          records.devices.claim(id, connection),
        );
        if (!isClaimed) {
          end(socket, DEVICE_CLOSED.gone);
          return;
        }
      } catch (error) {
        if (isProblem(error) && error.code === "not_found") {
          end(socket, DEVICE_CLOSED.gone);
          return;
        }
        logFailure("Connecting a device failed", error);
        end(socket, RESTART);
        return;
      }
      if (stopped || socket.readyState !== WebSocket.OPEN) {
        end(socket, RESTART);
        await release(device, connection);
        return;
      }
      held.set(connection, { device, socket, hasAnswered: false });
      send(socket, { type: "ping" });
    },

    /** Its devices are offline at once, until they have found another process. */
    stop: () => {
      stopped ??= (async () => {
        clearInterval(timer);
        const now = [...held];
        held.clear();
        for (const [, { socket }] of now) {
          end(socket, RESTART);
        }
        await looking;
        await Promise.all(now.map(([connection, { device }]) => release(device, connection)));
      })();
      return stopped;
    },
  };
}
