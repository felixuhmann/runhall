import { setTimeout as sleep } from "node:timers/promises";
import {
  DEVICE_CLOSED,
  DEVICE_HEADER,
  DEVICE_MESSAGE_LIMIT,
  DEVICE_PING_SECONDS,
  endpoints,
  RUNNER_VERSION_HEADER,
  toDevice,
} from "@company/shared";
import type { FromDevice, ToDevice } from "@company/shared";
import { WebSocket } from "ws";
import type { StoredDevice } from "../device/folder.ts";
import type { Turns } from "../turns/turns.ts";

/** Why the runner stops. After anything else it connects again. */
type End = { kind: "gone" | "replaced" } | { kind: "outdated"; version: string };

/** Only words of Runhall itself count. A proxy or a sign-in page of a network can answer 401 too. */
function endIn(status: number | undefined, headers: NodeJS.Dict<string | Array<string>>) {
  const version = headers[RUNNER_VERSION_HEADER];
  if (status === 401 && headers[DEVICE_HEADER] === "gone") {
    return { kind: "gone" } as const;
  }
  return status === 426 && typeof version === "string"
    ? ({ kind: "outdated", version } as const)
    : null;
}

function read(data: string): ToDevice | undefined {
  try {
    return toDevice.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

/** One connection, from its start to its end. */
function once(
  { origin, key }: StoredDevice,
  version: string,
  { signal, turns }: { signal: AbortSignal; turns: Turns },
  onOnline: () => void,
): Promise<End | null> {
  return new Promise((resolve) => {
    const socket = new WebSocket(origin.replace(/^http/u, "ws") + endpoints.deviceConnection.path, {
      headers: { authorization: "Bearer " + key, [RUNNER_VERSION_HEADER]: version },
      handshakeTimeout: 15_000,
      maxPayload: DEVICE_MESSAGE_LIMIT,
      perMessageDeflate: false,
    });
    let end: End | null = null;
    let isOnline = false;
    let silence: NodeJS.Timeout | undefined;
    const stop = () => {
      socket.terminate();
    };
    const listen = () => {
      clearTimeout(silence);
      silence = setTimeout(stop, 3 * DEVICE_PING_SECONDS * 1000);
    };
    const send = (message: FromDevice) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
      }
    };
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    socket.on("open", listen);
    socket.on("message", (data: Buffer, isBinary) => {
      const message = isBinary ? undefined : read(data.toString());
      if (!message) {
        stop();
        return;
      }
      listen();
      turns.heard();
      if (message.type === "report") {
        void turns.report();
        return;
      }
      if (message.type !== "ping") {
        turns.take(message);
        return;
      }
      send({ type: "pong" });
      // Runhall hears nothing before its first ping.
      if (!isOnline) {
        isOnline = true;
        onOnline();
        void turns.connected(send);
      }
    });
    socket.on("unexpected-response", (_, { statusCode, headers }) => {
      end = endIn(statusCode, headers);
      stop();
    });
    // Every error comes with a close.
    socket.on("error", () => undefined);
    socket.on("close", (code) => {
      clearTimeout(silence);
      signal.removeEventListener("abort", stop);
      turns.disconnected();
      resolve(
        code === DEVICE_CLOSED.gone
          ? { kind: "gone" }
          : code === DEVICE_CLOSED.replaced
            ? { kind: "replaced" }
            : end,
      );
    });
  });
}

/** Up to 1, 2, 4, 8, 16 and then 30 seconds. All computers of a server that restarts differ a little. */
export const waitAfter = (failures: number, chance = Math.random()) =>
  Math.min(30, 2 ** failures) * 1000 * (0.5 + chance / 2);

/** Null when `signal` ended it. */
export async function stayConnected(
  device: StoredDevice,
  version: string,
  { say, signal, turns }: { say: (line: string) => void; signal: AbortSignal; turns: Turns },
): Promise<End | null> {
  let failures = 0;
  while (!signal.aborted) {
    let isOnline = false;
    const end = await once(device, version, { signal, turns }, () => {
      say("Online");
      isOnline = true;
    });
    if (end) {
      return end;
    }
    if (isOnline) {
      say("Offline");
      failures = 0;
    }
    await sleep(waitAfter(failures), undefined, { signal }).catch(() => undefined);
    failures += 1;
  }
  return null;
}
