import { SOCKET_MESSAGE_LIMIT } from "@company/shared";
import { WebSocket } from "ws";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { isProblem } from "../../platform/problem.ts";
import type { Target, Screen } from "./desktop.service.ts";
import { screenFor, changeDriver } from "./desktop.service.ts";
import { computerKey } from "./docker.rules.ts";

export function relay(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  screen: Screen,
  client: WebSocket,
  signedIn: () => Promise<boolean>,
  closing: AbortSignal,
) {
  const access = screen.canDrive ? "act" : "watch";
  const query = new URLSearchParams({ person: actor.id, access });
  const computer = new WebSocket("ws://127.0.0.1:" + screen.port + "/viewers?" + query.toString(), {
    headers: { authorization: "Bearer " + computerKey(runtime.encryptionSecret, screen.id) },
    handshakeTimeout: 10_000,
    perMessageDeflate: false,
  });
  const close = () => {
    clearInterval(timer);
    closing.removeEventListener("abort", close);
    computer.terminate();
    client.terminate();
  };
  let checking = false;
  let alive = true;
  let seconds = 0;
  async function check() {
    if (checking) {
      return;
    }
    checking = true;
    const next =
      (await signedIn()) &&
      (await screenFor(runtime, actor, target).catch((error: unknown) => {
        if (isProblem(error) && error.code === "not_found") {
          return null;
        }
        throw error;
      }));
    if (
      !next ||
      next.id !== screen.id ||
      next.port !== screen.port ||
      next.canDrive !== screen.canDrive
    ) {
      close();
      if (screen.canDrive && (!next || !next.canDrive)) {
        await changeDriver(runtime, screen, actor, target, "give");
      }
    }
    checking = false;
  }
  // The computer can ping this server but not the laptop at the other end.
  const timer = setInterval(() => {
    if (++seconds % 20 === 0) {
      if (!alive) {
        return close();
      }
      alive = false;
      client.ping();
    }
    check().catch(close);
  }, 1000);
  client.on("pong", () => {
    alive = true;
  });
  for (const [from, to] of [
    [client, computer],
    [computer, client],
  ] as const) {
    from.on("error", close);
    from.on("close", close);
    from.on("message", (data: Buffer, binary) => {
      if (
        !binary ||
        (from === client && data.byteLength > SOCKET_MESSAGE_LIMIT) ||
        to.readyState !== WebSocket.OPEN ||
        to.bufferedAmount > 8 * 1024 * 1024
      ) {
        return close();
      }
      to.send(data, { binary: true });
    });
  }
  closing.addEventListener("abort", close, { once: true });
  if (closing.aborted) {
    close();
  }
}
